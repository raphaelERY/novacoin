import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { createServer, request as httpRequest } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { WebSocketServer } from 'ws';
import { randomUUID } from 'node:crypto';
import { NAMES_ADDRESS, NAME_RE, blockHash, buildDirectory, formatAmount, isValidAddress, lockedPremine, normName, type Block } from '@nova/shared';
import type { NovaNode } from '../node';
import { ValidationError } from '../core/validation';
import { createAdmin, type AdminConfig } from '../security/admin';
import { audit } from '../security/audit';
import { createShop, type ShopConfig } from '../shop/shop';
import { createPool } from '../mining/pool';
import { createDemo } from '../demo/trading';

export interface ServerOptions {
  corsOrigin?: string;
  rateLimitPerMin?: number;
  /** Transactions soumises max par minute et par IP. */
  txPerMin?: number;
  admin?: AdminConfig;
  /** Clé privée du pool de minage (active /api/pool/*). */
  poolKey?: string;
  /** true derrière un reverse proxy local (Caddy) : l'IP client est lue dans X-Forwarded-For. */
  trustProxy?: boolean | number;
  /** Si défini (ex. http://127.0.0.1:3000), tout ce qui n'est pas /api, /ws ou /p2p est transmis au site :
   *  une seule adresse publique pour tout NovaCoin (tunnel HTTPS vers un PC). */
  frontendUrl?: string;
  shop?: ShopConfig;
}

/** IP réelle du client, y compris pour les WebSocket (qui ne passent pas par Express). */
function socketIp(req: IncomingMessage, trustProxy: boolean | number): string {
  const remote = req.socket.remoteAddress ?? '';
  if (typeof trustProxy === 'number') {
    const hops = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    return hops[hops.length - trustProxy] ?? remote; // entrée ajoutée par le dernier proxy de confiance
  }
  const loopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  const xff = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return trustProxy && loopback && xff.length ? xff[xff.length - 1] : remote; // entrée ajoutée par notre proxy
}

/** En-têtes de sécurité de l'API (réponses JSON uniquement : rien ne doit y être exécuté ni encadré). */
function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-site',
    'Cache-Control': 'no-store',
  });
  next();
}

const int = (v: unknown, def: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? Math.min(n, max) : def;
};

const summary = (b: Block) => ({
  height: b.height, hash: b.hash, previousHash: b.previousHash, timestamp: b.timestamp, difficulty: b.difficulty,
  nonce: b.nonce, miner: b.miner, txCount: b.transactions.length, reward: b.transactions[0]?.amount ?? '0',
});

/** API REST + WebSocket (/ws pour l'interface, /p2p pour les pairs). */
export function createApp(node: NovaNode, opts: ServerOptions = {}) {
  const app = express();
  const c = node.chain;
  const trustProxy = typeof opts.trustProxy === 'number' ? opts.trustProxy : !!opts.trustProxy;
  app.disable('x-powered-by');
  if (trustProxy !== false) app.set('trust proxy', typeof trustProxy === 'number' ? trustProxy : 'loopback'); // sinon toutes les requêtes semblent venir du proxy
  app.use('/api', securityHeaders); // les pages du site reçoivent leurs propres en-têtes (CSP à nonce)
  const origins = (opts.corsOrigin ?? '*').split(',').map((o) => o.trim()).filter(Boolean);
  // cookies admin uniquement vers des origines explicites (jamais avec '*')
  app.use(cors(origins.includes('*') ? { origin: '*' } : { origin: origins, credentials: true }));
  const smallJson = express.json({ limit: '64kb' }), imageJson = express.json({ limit: '800kb' });
  // seul l'envoi d'image (admin) accepte un corps plus gros
  app.use((req, res, next) => (req.path === '/api/shop/images' ? imageJson : smallJson)(req, res, next));
  const limiter = (limit: number, windowMs = 60_000) => rateLimit({
    windowMs, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    validate: { xForwardedForHeader: trustProxy !== false }, // hors proxy, l'en-tête est ignoré (non falsifiable) : pas besoin d'alerter
    handler: (req, res) => { audit('rate_limited', { ip: req.ip, detail: req.path }); res.status(429).json({ error: 'Trop de requêtes, ralentissez.' }); },
  });
  app.use('/api', limiter(opts.rateLimitPerMin ?? 600));

  const api = express.Router();
  const adm = createAdmin({ allowedOrigins: origins.filter((o) => o !== '*'), ...opts.admin });
  const admin = adm.requireAdmin;
  api.use('/admin', adm.router);
  api.use('/shop', createShop(node, opts.shop ?? {}, admin));

  // NFT : lecture publique de l'état de la blockchain
  const nftView = (n: { id: string }) => ({ ...n, ...c.state.nfts.get(n.id) });
  api.get('/nfts', (req, res) => {
    const owner = typeof req.query.owner === 'string' ? req.query.owner : null;
    if (owner !== null && !isValidAddress(owner)) return void res.status(400).json({ error: 'Adresse invalide' });
    const all = [...c.state.nfts.values()].filter((n) => !owner || n.owner === owner);
    res.json({ total: all.length, nfts: all.slice(-500).reverse().map(nftView) });
  });
  api.get('/nfts/:id', (req, res) => {
    const n = c.state.nfts.get(req.params.id);
    if (!n) return void res.status(404).json({ error: 'NFT introuvable' });
    const history = node.store.nftHistory(n.id);
    res.json({ ...n, history });
  });

  // Annuaire des pseudos, recalculé seulement quand la pointe de la chaîne change
  let dir = { tip: '', ...buildDirectory([]) };
  const directory = () => {
    if (dir.tip !== c.tip.hash) dir = { tip: c.tip.hash, ...buildDirectory(node.store.txsTo(NAMES_ADDRESS)) };
    return dir;
  };
  api.get('/names/:name', (req, res) => {
    const name = normName(req.params.name);
    if (!NAME_RE.test(name)) return void res.status(400).json({ error: 'Pseudo invalide : 3 à 20 caractères parmi a-z, 0-9 et _' });
    const address = directory().byName.get(name);
    if (!address) return void res.status(404).json({ error: `@${name} n’est attribué à aucun compte`, available: true });
    res.json({ name, address });
  });

  // --- Offre : adresses standard lues par CoinGecko, CoinMarketCap et les plateformes (un nombre en texte brut) ---
  // Circulation = NVC créés − NVC brûlés (adresses sans clé) − part du fondateur encore verrouillée.
  const BURN = [NAMES_ADDRESS];
  const supplyNow = () => {
    const minted = c.supply(), burned = BURN.reduce((s, a) => s + c.state.balance(a), 0n);
    const locked = lockedPremine(node.cfg, Date.now()), max = BigInt(node.cfg.maxSupply) * 10n ** BigInt(node.cfg.decimals);
    const circulating = minted - burned - locked;
    return { max, minted, burned, locked, circulating: circulating > 0n ? circulating : 0n };
  };
  const plain = (u: bigint) => formatAmount(u).replace(/,/g, '');
  api.get('/supply/total', (_req, res) => void res.type('text/plain').send(plain(supplyNow().max)));
  api.get('/supply/circulating', (_req, res) => void res.type('text/plain').send(plain(supplyNow().circulating)));
  api.get('/supply', (_req, res) => {
    const x = supplyNow();
    res.json(Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plain(v)])));
  });

  // Plus gros détenteurs (rich list), avec les adresses connues nommées
  api.get('/richlist', (req, res) => {
    const limit = int(req.query.limit, 100, 500), minted = c.supply();
    const labels = new Map([[node.cfg.premineAddress, 'Fondateur (part en partie verrouillée)'], [NAMES_ADDRESS, 'Adresse de brûlage (pseudos)']]);
    const all = [...c.state.balances].filter(([, b]) => b > 0n).sort((x, y) => (y[1] > x[1] ? 1 : y[1] < x[1] ? -1 : 0));
    res.json({
      holders: all.length, minted: minted.toString(),
      top: all.slice(0, limit).map(([address, balance], i) => ({
        rank: i + 1, address, balance: balance.toString(), share: Number((balance * 1_000_000n) / (minted || 1n)) / 10_000,
        name: directory().byAddr.get(address) ?? null, label: labels.get(address) ?? null,
      })),
    });
  });

  api.get('/info', (_req, res) => {
    res.json({
      name: node.cfg.name, symbol: node.cfg.symbol, decimals: node.cfg.decimals, config: node.cfg,
      height: c.height, tipHash: c.tip.hash, genesisHash: c.chain[0].hash, difficulty: c.tip.difficulty,
      nextDifficulty: c.nextDifficulty(), totalWork: c.totalWork.toString(), reward: c.reward(c.height + 1).toString(),
      nextHalving: (Math.floor((c.height + 1) / node.cfg.halvingInterval) + 1) * node.cfg.halvingInterval,
      supply: c.supply().toString(), maxSupply: (BigInt(node.cfg.maxSupply) * 10n ** BigInt(node.cfg.decimals)).toString(),
      mempool: node.mempool.txs.size, peers: node.p2p.peers.size, mining: node.miner.running, adminRequired: adm.enabled,
    });
  });

  /**
   * Indicateurs réels par heure (24h) ou par jour (7d/30d/90d), calculés depuis la blockchain.
   * Aucun prix : NVC n'est coté sur aucun marché.
   */
  const RANGES: Record<string, [number, number]> = { '24h': [24, 3_600_000], '7d': [7, 86_400_000], '30d': [30, 86_400_000], '90d': [90, 86_400_000] };
  api.get('/stats/activity', (req, res) => {
    const [n, step] = RANGES[String(req.query.range)] ?? RANGES['30d'];
    const now = Date.now(), last = Math.floor(now / step) * step, start = last - (n - 1) * step;
    const tx = node.store.activity(start, step);
    const blocks = new Array(n).fill(0), work = new Array(n).fill(0n), tipAt = new Array(n).fill(-1);
    let h = 0;
    for (const b of c.chain) {
      if (b.timestamp < start) { h = b.height; continue; }
      const i = Math.min(n - 1, Math.floor((b.timestamp - start) / step));
      if (b.height > 0) { blocks[i]++; work[i] += BigInt(b.difficulty); }
      tipAt[i] = b.height;
    }
    const series = [];
    for (let i = 0; i < n; i++) {
      if (tipAt[i] >= 0) h = tipAt[i];
      const t = start + i * step, seconds = Math.max(1, (i === n - 1 ? now - t : step) / 1000);
      const a = tx.get(t);
      series.push({
        t, transfers: a?.transfers ?? 0, volume: a?.volume ?? '0', active: a?.active ?? 0,
        blocks: blocks[i], hashrate: Number(work[i]) / seconds, supply: c.supply(h).toString(),
      });
    }
    res.json({ price: null, priceNote: 'NVC n’est échangé sur aucun marché : il n’a pas encore de prix.', step, series });
  });

  api.get('/stats', (req, res) => {
    const n = int(req.query.blocks, 50, 500);
    const recent = c.chain.slice(Math.max(1, c.chain.length - n));
    const series = recent.map((b) => ({
      height: b.height, difficulty: b.difficulty, txCount: b.transactions.length - 1,
      blockTime: b.height > 1 ? (b.timestamp - c.chain[b.height - 1].timestamp) / 1000 : null,
    }));
    const times = series.map((s) => s.blockTime).filter((t): t is number => t !== null);
    const avgBlockTime = times.length ? times.reduce((a, b) => a + b, 0) / times.length : null;
    res.json({
      height: c.height, difficulty: c.tip.difficulty, avgBlockTime,
      // hashrate réseau estimé = difficulté moyenne / temps moyen
      networkHashrate: avgBlockTime ? Math.round(recent.reduce((a, b) => a + b.difficulty, 0) / recent.length / avgBlockTime) : 0,
      supply: c.supply().toString(), accounts: c.state.balances.size, mempool: node.mempool.txs.size,
      peers: node.p2p.peers.size, series,
    });
  });

  api.get('/chain/validate', (_req, res) => {
    try { c.validateChain(c.chain, Infinity); res.json({ valid: true, height: c.height }); }
    catch (e) { res.json({ valid: false, error: (e as Error).message }); }
  });

  api.get('/blocks', (req, res) => {
    const limit = int(req.query.limit, 20, 100), offset = int(req.query.offset, 0, 1e9);
    const end = Math.max(0, c.chain.length - offset);
    res.json({ total: c.chain.length, blocks: c.chain.slice(Math.max(0, end - limit), end).reverse().map(summary) });
  });

  api.get('/blocks/:id', (req, res) => {
    const b = c.getBlock(req.params.id);
    if (!b) return void res.status(404).json({ error: 'Bloc introuvable' });
    res.json({ ...b, confirmations: c.height - b.height + 1, size: JSON.stringify(b).length });
  });

  api.get('/transactions', (req, res) => {
    res.json({ transactions: node.store.latestTxs(int(req.query.limit, 20, 100), req.query.coinbase !== 'false').map((t) => ({ ...t, status: 'confirmed', confirmations: c.height - t.blockHeight + 1 })) });
  });

  api.get('/transactions/:hash', (req, res) => {
    const pending = node.mempool.txs.get(req.params.hash);
    if (pending) return void res.json({ ...pending, status: 'pending', confirmations: 0 });
    const tx = node.store.getTx(req.params.hash);
    if (!tx) return void res.status(404).json({ error: 'Transaction introuvable' });
    res.json({ ...tx, status: 'confirmed', confirmations: c.height - tx.blockHeight + 1 });
  });

  api.post('/transactions', limiter(opts.txPerMin ?? 30), (req, res) => {
    const tx = node.submitTx(req.body);
    res.status(201).json({ hash: tx.hash, status: 'pending' });
  });

  api.get('/mempool', (_req, res) => res.json({ transactions: [...node.mempool.txs.values()] }));

  api.get('/address/:address', (req, res) => {
    const a = req.params.address;
    if (!isValidAddress(a)) return void res.status(400).json({ error: 'Adresse invalide' });
    const limit = int(req.query.limit, 50, 200), offset = int(req.query.offset, 0, 1e9);
    const pending = node.mempool.pendingFor(a);
    const outgoing = pending.filter((t) => t.from === a).reduce((s, t) => s + BigInt(t.amount) + BigInt(t.fee), 0n);
    const incoming = pending.filter((t) => t.to === a).reduce((s, t) => s + BigInt(t.amount), 0n);
    const balance = c.state.balance(a);
    const locked = a === node.cfg.premineAddress ? lockedPremine(node.cfg, Date.now()) : 0n;
    res.json({
      address: a, name: directory().byAddr.get(a) ?? null, balance: balance.toString(), spendable: (balance - outgoing - locked > 0n ? balance - outgoing - locked : 0n).toString(), locked: locked.toString(), pendingIn: incoming.toString(),
      pendingOut: outgoing.toString(), nonce: c.state.nonce(a), nextNonce: node.mempool.nextNonce(a, c.state),
      txCount: node.store.countTxsByAddress(a), minedBlocks: node.store.minedHeights(a, 1e9).length,
      pending: pending.map((t) => ({ ...t, status: 'pending' })),
      transactions: node.store.txsByAddress(a, limit, offset).map((t) => ({ ...t, status: 'confirmed', confirmations: c.height - t.blockHeight + 1 })),
    });
  });

  api.get('/search/:q', (req, res) => {
    const q = req.params.q.trim().toLowerCase();
    if (q.startsWith('@')) {
      const a = directory().byName.get(normName(q));
      return void (a ? res.json({ type: 'address', id: a }) : res.status(404).json({ error: `Pseudo ${q} inconnu` }));
    }
    if (isValidAddress(q)) return void res.json({ type: 'address', id: q });
    if (c.getBlock(q)) return void res.json({ type: 'block', id: String(c.getBlock(q)!.height) });
    if (node.mempool.txs.has(q) || node.store.getTx(q)) return void res.json({ type: 'tx', id: q });
    res.status(404).json({ error: 'Aucun résultat (hauteur, hash de bloc, hash de tx ou adresse)' });
  });

  api.get('/mining', (_req, res) => res.json({ ...node.miner.status(), difficulty: c.nextDifficulty(), reward: c.reward(c.height + 1).toString(), targetBlockTime: node.cfg.targetBlockTime }));
  if (opts.poolKey) api.use('/pool', createPool(node, opts.poolKey, limiter));
  api.use('/demo', createDemo(node, limiter, (a) => directory().byAddr.get(a) ?? null));

  // --- Minage à distance (programme téléchargeable) : le nœud donne le travail, le mineur renvoie le nonce trouvé ---
  const work = new Map<string, Block>(); // gabarits récents, par identifiant
  const reported = new Map<string, { hashrate: number; threads: number; at: number }>(); // puissance déclarée par chaque mineur
  api.get('/mining/work', limiter(120), (req, res) => {
    const address = String(req.query.address ?? '');
    if (!isValidAddress(address)) return void res.status(400).json({ error: 'Adresse de récompense invalide' });
    const hr = Number(req.query.hashrate), th = Number(req.query.threads);
    if (Number.isFinite(hr) && hr >= 0 && hr < 1e12) reported.set(address, { hashrate: Math.round(hr), threads: Number.isSafeInteger(th) && th > 0 && th < 1024 ? th : 0, at: Date.now() });
    const tpl = node.template(address), id = randomUUID();
    work.set(id, tpl);
    if (work.size > 500) work.delete(work.keys().next().value!); // garde les plus récents
    const { transactions, ...header } = tpl;
    res.json({ id, header, txCount: transactions.length });
  });
  api.post('/mining/submit', limiter(60), (req, res) => {
    const { id, nonce } = req.body ?? {};
    const tpl = typeof id === 'string' ? work.get(id) : undefined;
    if (!tpl) return void res.status(410).json({ error: 'Travail expiré : demandez-en un nouveau' });
    if (!Number.isSafeInteger(nonce) || nonce < 0) return void res.status(400).json({ error: 'Nonce invalide' });
    const block = { ...tpl, nonce, hash: '' };
    block.hash = blockHash(block);
    try { node.submitBlock(block, 'miner'); }
    catch (e) { return void res.status(409).json({ error: `Bloc refusé : ${(e as Error).message}` }); }
    work.delete(id);
    res.status(201).json({ height: block.height, hash: block.hash, reward: block.transactions[0].amount });
  });
  // Mineurs solo actifs (puissance déclarée dans les 90 dernières secondes)
  api.get('/network/miners', (_req, res) => {
    const now = Date.now(), live = [...reported.values()].filter((r) => now - r.at < 90_000);
    res.json({ solo: live.length, soloHashrate: live.reduce((s, r) => s + r.hashrate, 0) });
  });
  // Suivi d'un mineur : puissance déclarée (dernière minute) et puissance prouvée par les blocs trouvés en 24 h
  api.get('/mining/address/:address', (req, res) => {
    const a = req.params.address;
    if (!isValidAddress(a)) return void res.status(400).json({ error: 'Adresse invalide' });
    const since = Date.now() - 86_400_000;
    const blocks = node.store.minedHeights(a, 1000).map((h) => c.getBlock(String(h))!).filter(Boolean)
      .map((b) => ({ height: b.height, hash: b.hash, timestamp: b.timestamp, difficulty: b.difficulty, reward: b.transactions[0]?.amount ?? '0', signed: !!b.signature }))
      .filter((b) => !b.signed);
    const day = blocks.filter((b) => b.timestamp >= since);
    const r = reported.get(a);
    res.json({
      live: r && Date.now() - r.at < 90_000 ? r : null,
      blocks24h: day.length, provenHashrate: Math.round(day.reduce((s, b) => s + b.difficulty, 0) / 86_400),
      totalBlocks: blocks.length, totalReward: blocks.reduce((s, b) => s + BigInt(b.reward), 0n).toString(),
      recent: blocks.slice(0, 10), difficulty: c.nextDifficulty(), targetBlockTime: node.cfg.targetBlockTime,
    });
  });

  api.post('/mining/start', admin, (req, res) => {
    const { address, threads } = req.body ?? {};
    try { node.miner.start(address, threads === undefined ? undefined : Number(threads)); }
    catch (e) { throw new ValidationError((e as Error).message); }
    audit('mining_start', { ip: req.ip, detail: String(address).slice(0, 60) });
    res.json(node.miner.status());
  });
  api.post('/mining/stop', admin, (req, res) => { node.miner.stop(); audit('mining_stop', { ip: req.ip }); res.json(node.miner.status()); });

  api.get('/network/peers', (_req, res) => res.json({ peers: node.p2p.list() }));
  api.post('/network/peers', admin, (req, res) => {
    try { node.p2p.connect(String(req.body?.url ?? '')); }
    catch (e) { throw new ValidationError((e as Error).message); }
    audit('peer_add', { ip: req.ip, detail: String(req.body?.url ?? '').slice(0, 120) });
    res.status(202).json({ ok: true });
  });

  // NB : aucun endpoint ne reçoit de clé privée — les wallets sont générés et signent côté client.
  app.use('/api', api);
  if (opts.frontendUrl) {
    const target = new URL(opts.frontendUrl);
    app.use((req, res) => {
      if (req.path.startsWith('/api')) return void res.status(404).json({ error: 'Route inconnue' });
      // relais HTTP simple vers Next.js : l'en-tête Host d'origine est conservé (CSP, cookies)
      const up = httpRequest({ host: target.hostname, port: target.port, method: req.method, path: req.originalUrl, headers: req.headers }, (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      });
      up.on('error', () => { if (!res.headersSent) res.status(502).json({ error: 'Site momentanément indisponible' }); });
      req.pipe(up);
    });
  }
  app.use((_req, res) => res.status(404).json({ error: 'Route inconnue' }));
  app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ValidationError) return void res.status(400).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return void res.status(400).json({ error: 'JSON invalide' });
    if (err.status && err.status < 500) return void res.status(err.status).json({ error: err.message });
    console.error('[api]', err);
    res.status(500).json({ error: 'Erreur interne' });
  });

  const server = createServer(app);
  const clients = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  node.on('event', (e) => { const s = JSON.stringify(e); for (const ws of clients.clients) if (ws.readyState === ws.OPEN) ws.send(s); });
  // statut de minage diffusé chaque seconde pendant le minage
  const tick = setInterval(() => { if (node.miner.running) node.emit('event', { type: 'mining', status: node.miner.status() }); }, 1000);
  server.on('close', () => clearInterval(tick));
  // limites de connexions temps réel : 20 par IP, 2000 au total (anti-saturation)
  const perIp = new Map<string, number>();
  server.on('upgrade', (req, socket, head) => {
    const path = (req.url ?? '').split('?')[0];
    const ip = socketIp(req, trustProxy);
    if (path === '/p2p') return node.p2p.handleUpgrade(req, socket, head, ip);
    if (path !== '/ws' || (perIp.get(ip) ?? 0) >= 20 || clients.clients.size >= 2000) {
      if (path === '/ws') audit('ws_limit', { ip });
      return void socket.destroy();
    }
    clients.handleUpgrade(req, socket, head, (ws) => {
      perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
      ws.on('close', () => { const n = (perIp.get(ip) ?? 1) - 1; if (n > 0) perIp.set(ip, n); else perIp.delete(ip); });
      ws.on('message', () => ws.close(1008, 'lecture seule')); // canal en lecture seule
      ws.send(JSON.stringify({ type: 'hello', height: c.height }));
    });
  });
  return { app, server };
}
