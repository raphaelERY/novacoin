import { EventEmitter } from 'node:events';
import { CONFIG, type Block, type ChainConfig, type Transaction } from '@nova/shared';
import { Blockchain } from './core/blockchain';
import { Mempool } from './core/mempool';
import { Store } from './db/store';
import { Miner } from './mining/miner';
import { P2P } from './p2p/network';

export interface NodeOptions { dbPath?: string; config?: Partial<ChainConfig>; peers?: string[] }

/** Un nœud complet : chaîne + mempool + mineur + réseau. Émet 'event' pour les clients WebSocket. */
export class NovaNode extends EventEmitter {
  cfg: ChainConfig;
  store: Store;
  chain: Blockchain;
  mempool: Mempool;
  miner: Miner;
  p2p: P2P;

  constructor(opts: NodeOptions = {}) {
    super();
    this.cfg = { ...CONFIG, ...opts.config };
    this.store = new Store(opts.dbPath ?? ':memory:');
    this.chain = new Blockchain(this.cfg, this.store);
    this.mempool = new Mempool(this.cfg);
    this.miner = new Miner(this);
    this.p2p = new P2P(this);
    this.miner.on('error', (e) => console.error('[miner]', e.message));
    this.miner.on('status', () => this.emit('event', { type: 'mining', status: this.miner.status() }));
    for (const p of opts.peers ?? []) this.p2p.connect(p);
  }

  template(miner: string) { return this.chain.template(miner, this.mempool.select(this.chain.state)); }

  /** Point d'entrée unique des blocs (mineur local ou pair). Lève ValidationError si invalide. */
  submitBlock(block: Block, origin: 'miner' | 'peer', from?: unknown) {
    this.chain.addBlock(block);
    this.mempool.revalidate(this.chain.state);
    this.p2p.broadcast({ type: 'BLOCK', block }, from);
    this.miner.newJob();
    this.emit('event', { type: 'block', height: block.height, hash: block.hash, origin });
  }

  submitTx(tx: unknown, from?: unknown): Transaction {
    const t = this.mempool.add(tx, this.chain.state);
    this.p2p.broadcast({ type: 'TX', tx: t }, from);
    this.miner.newJob();
    this.emit('event', { type: 'tx', hash: t.hash });
    return t;
  }

  replaceChain(blocks: Block[]) {
    const orphaned = this.chain.replaceChain(blocks);
    this.mempool.revalidate(this.chain.state, orphaned);
    this.miner.newJob();
    this.p2p.broadcast({ type: 'BLOCK', block: this.chain.tip }); // annonce la nouvelle pointe
    this.emit('event', { type: 'reorg', height: this.chain.height });
  }

  close() {
    this.miner.stop();
    this.p2p.close();
    this.store.close();
  }
}
