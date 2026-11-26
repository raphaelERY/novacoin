import WebSocket, { WebSocketServer } from 'ws';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { NovaNode } from '../node';

type Msg =
  | { type: 'HELLO'; genesis: string; height: number; work: string }
  | { type: 'BLOCK'; block: unknown }
  | { type: 'TX'; tx: unknown }
  | { type: 'GET_CHAIN' }
  | { type: 'CHAIN'; blocks: unknown[] }
  | { type: 'GET_MEMPOOL' }
  | { type: 'MEMPOOL'; txs: unknown[] };

interface Peer { ws: WebSocket; url?: string; remote: string; ip?: string; inbound: boolean; height: number; work: bigint; helloed: boolean; msgs: number; window: number }

const MAX_MSG_PER_SEC = 300;
const MAX_PAYLOAD = 64 * 1024 * 1024;

/**
 * Réseau P2P par WebSocket (chemin /p2p). Chaque message reçu est validé par le
 * consensus avant d'être relayé ; un pair qui inonde ou envoie du JSON invalide est déconnecté.
 * shortcut: synchronisation par téléchargement de la chaîne complète, passer à headers-first si la chaîne devient grande.
 */
export class P2P {
  peers = new Set<Peer>();
  private wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
  private wanted = new Set<string>(); // URLs sortantes à maintenir
  private timers = new Set<NodeJS.Timeout>();
  private closed = false;

  constructor(private node: NovaNode) {
  }

  /** Connexion entrante d'un pair : 64 pairs entrants max, 4 par IP (anti-Sybil/saturation basique). */
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, ip = req.socket.remoteAddress ?? '') {
    const inbound = [...this.peers].filter((p) => p.inbound);
    if (inbound.length >= 64 || inbound.filter((p) => p.ip === ip).length >= 4) return void socket.destroy();
    this.wss.handleUpgrade(req, socket, head, (ws) => this.add(ws, true, ip, undefined, ip));
  }

  connect(url: string) {
    if (!/^wss?:\/\/[^\s]+$/.test(url)) throw new Error('URL de pair invalide (ws://hôte:port/p2p)');
    if ([...this.peers].some((p) => p.url === url)) return;
    this.wanted.add(url);
    const ws = new WebSocket(url, { maxPayload: MAX_PAYLOAD, handshakeTimeout: 5000 });
    ws.on('open', () => this.add(ws, false, url, url));
    ws.on('error', () => { /* géré par close */ });
    ws.on('close', () => this.retry(url));
  }

  private retry(url: string) {
    if (this.closed || !this.wanted.has(url) || [...this.peers].some((p) => p.url === url)) return;
    const t = setTimeout(() => { this.timers.delete(t); if (!this.closed) this.connect(url); }, 5000);
    this.timers.add(t);
  }

  private add(ws: WebSocket, inbound: boolean, remote: string, url?: string, ip?: string) {
    const peer: Peer = { ws, url, remote, ip, inbound, height: 0, work: 0n, helloed: false, msgs: 0, window: Date.now() };
    this.peers.add(peer);
    ws.on('message', (data) => this.onMessage(peer, data.toString()));
    ws.on('close', () => this.peers.delete(peer));
    this.send(peer, this.hello());
  }

  private hello(): Msg {
    const c = this.node.chain;
    return { type: 'HELLO', genesis: c.chain[0].hash, height: c.height, work: c.totalWork.toString() };
  }

  private send(peer: Peer, msg: Msg) {
    if (peer.ws.readyState === WebSocket.OPEN) peer.ws.send(JSON.stringify(msg));
  }

  broadcast(msg: Msg, except?: unknown) {
    for (const p of this.peers) if (p !== except && p.helloed) this.send(p, msg);
  }

  private onMessage(peer: Peer, raw: string) {
    const now = Date.now();
    if (now - peer.window > 1000) { peer.window = now; peer.msgs = 0; }
    if (++peer.msgs > MAX_MSG_PER_SEC) return peer.ws.close(1008, 'rate limit');
    let msg: Msg;
    try { msg = JSON.parse(raw); } catch { return peer.ws.close(1003, 'json invalide'); }
    if (!msg || typeof msg !== 'object') return peer.ws.close(1003, 'message invalide');
    const c = this.node.chain;
    try {
      switch (msg.type) {
        case 'HELLO': {
          if (msg.genesis !== c.chain[0].hash) return peer.ws.close(1008, 'genesis différent');
          peer.helloed = true;
          peer.height = Number(msg.height) || 0;
          peer.work = BigInt(String(msg.work).replace(/\D/g, '') || '0');
          if (peer.work > c.totalWork) this.send(peer, { type: 'GET_CHAIN' });
          this.send(peer, { type: 'GET_MEMPOOL' });
          break;
        }
        case 'BLOCK': {
          const b = msg.block as { hash?: string; height?: number; previousHash?: string };
          if (!b || c.getBlock(String(b.hash))) break;
          if (b.previousHash !== c.tip.hash) {
            // bloc d'une autre branche ou en avance : on demande la chaîne complète du pair
            if ((b.height ?? 0) > c.height) this.send(peer, { type: 'GET_CHAIN' });
            break;
          }
          this.node.submitBlock(msg.block as never, 'peer', peer);
          peer.height = Math.max(peer.height, b.height ?? 0);
          break;
        }
        case 'TX':
          if (!this.node.mempool.txs.has((msg.tx as { hash?: string })?.hash ?? '')) this.node.submitTx(msg.tx, peer);
          break;
        case 'GET_CHAIN':
          this.send(peer, { type: 'CHAIN', blocks: c.chain });
          break;
        case 'CHAIN':
          if (Array.isArray(msg.blocks) && msg.blocks.length > c.chain.length - 1) this.node.replaceChain(msg.blocks as never);
          break;
        case 'GET_MEMPOOL':
          this.send(peer, { type: 'MEMPOOL', txs: [...this.node.mempool.txs.values()] });
          break;
        case 'MEMPOOL':
          for (const tx of Array.isArray(msg.txs) ? msg.txs.slice(0, 5000) : []) {
            try { this.node.submitTx(tx, peer); } catch { /* déjà connue ou invalide */ }
          }
          break;
        default:
          peer.ws.close(1003, 'type inconnu');
      }
    } catch (e) {
      // donnée invalide du pair : on la rejette sans planter le nœud
      if (process.env.P2P_DEBUG) console.warn('[p2p]', peer.remote, (e as Error).message);
    }
  }

  list() {
    return [...this.peers].map((p) => ({ url: p.url ?? null, remote: p.remote, inbound: p.inbound, height: p.height, connected: p.helloed }));
  }

  close() {
    this.closed = true;
    this.timers.forEach(clearTimeout);
    for (const p of this.peers) p.ws.terminate();
    this.wss.close();
  }
}
