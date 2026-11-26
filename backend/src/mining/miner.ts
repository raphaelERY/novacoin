import { EventEmitter } from 'node:events';
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { headerPrefix, isValidAddress, targetFor, type Block } from '@nova/shared';

export interface MinerHost {
  template(miner: string): Block;
  submitBlock(block: Block, origin: 'miner'): void;
}

export interface MinedRecord { height: number; hash: string; reward: string; timestamp: number; durationMs: number; txCount: number }

/** Mineur multi-thread : un Worker par thread, chacun explore les nonces start, start+threads, … */
export class Miner extends EventEmitter {
  private workers: Worker[] = [];
  private jobId = 0;
  private job?: Block;
  private jobStarted = 0;
  private samples: { t: number; h: number }[] = [];
  address = '';
  threads = 0;
  startedAt = 0;
  totalHashes = 0;
  mined: MinedRecord[] = [];

  constructor(private host: MinerHost) { super(); }

  get running() { return this.workers.length > 0; }
  static maxThreads() { return Math.max(1, availableParallelism()); }

  start(address: string, threads = Math.max(1, Math.floor(Miner.maxThreads() / 2))) { // moitié des cœurs : le PC reste fluide
    if (!isValidAddress(address)) throw new Error('Adresse de minage invalide');
    if (!Number.isInteger(threads) || threads < 1 || threads > Miner.maxThreads()) throw new Error(`Threads : 1 à ${Miner.maxThreads()}`);
    this.stop();
    this.address = address;
    this.threads = threads;
    this.startedAt = Date.now();
    this.totalHashes = 0;
    this.samples = [];
    for (let i = 0; i < threads; i++) {
      const w = new Worker(new URL('./worker.mjs', import.meta.url));
      w.on('message', (m) => this.onMessage(m));
      w.on('error', (e) => this.emit('error', e));
      this.workers.push(w);
    }
    this.newJob();
    this.emit('status');
  }

  stop() {
    if (!this.running) return;
    for (const w of this.workers) void w.terminate();
    this.workers = [];
    this.job = undefined;
    this.emit('status');
  }

  /** À appeler quand la pointe ou la mempool change. */
  newJob() {
    if (!this.running) return;
    const tpl = this.host.template(this.address);
    // le chrono ne repart que pour une nouvelle hauteur, pas quand la mempool change
    if (tpl.height !== this.job?.height) this.jobStarted = Date.now();
    this.job = tpl;
    const id = ++this.jobId;
    const prefix = headerPrefix(tpl);
    const target = targetFor(tpl.difficulty).toString(16).padStart(64, '0');
    this.workers.forEach((w, i) => w.postMessage({ type: 'job', id, prefix, target, start: i, step: this.workers.length }));
  }

  private onMessage(m: { type: string; id: number; hashes: number; nonce?: number; hash?: string }) {
    this.totalHashes += m.hashes;
    this.samples.push({ t: Date.now(), h: m.hashes });
    if (m.type !== 'found' || m.id !== this.jobId || !this.job) return;
    const block = { ...this.job, nonce: m.nonce!, hash: m.hash! };
    const durationMs = Date.now() - this.jobStarted; // avant submitBlock, qui relance un job
    this.job = undefined;
    try {
      this.host.submitBlock(block, 'miner');
      this.mined.unshift({
        height: block.height, hash: block.hash, reward: block.transactions[0].amount, timestamp: block.timestamp,
        durationMs, txCount: block.transactions.length - 1,
      });
      this.mined = this.mined.slice(0, 100);
      this.emit('mined', block);
    } catch (e) {
      this.emit('error', e);
      this.newJob();
    }
  }

  /** Hashrate moyen sur les 5 dernières secondes. */
  hashrate(): number {
    const now = Date.now();
    this.samples = this.samples.filter((s) => now - s.t < 5000);
    const elapsed = Math.min(5000, now - this.startedAt);
    return elapsed > 0 ? Math.round((this.samples.reduce((a, s) => a + s.h, 0) * 1000) / elapsed) : 0;
  }

  status() {
    return {
      running: this.running, address: this.address, threads: this.threads, maxThreads: Miner.maxThreads(),
      hashrate: this.running ? this.hashrate() : 0, totalHashes: this.totalHashes,
      startedAt: this.running ? this.startedAt : null,
      currentJob: this.job ? { height: this.job.height, difficulty: this.job.difficulty, txCount: this.job.transactions.length - 1, startedAt: this.jobStarted } : null,
      mined: this.mined,
    };
  }
}
