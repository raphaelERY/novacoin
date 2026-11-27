import { EventEmitter } from 'node:events';
import {
  COINBASE, UNIT, blockHash, isValidAddress, meetsTarget, merkleRoot, sha256Hex, txHash, verifyBlockSignature,
  type Block, type ChainConfig, type Transaction,
} from '@nova/shared';
import type { Store } from '../db/store';
import { State, ValidationError, assertBlockShape, makeCoinbase } from './validation';

export class Blockchain extends EventEmitter {
  chain: Block[] = [];
  state = new State();
  totalWork = 0n;
  private byHash = new Map<string, Block>();

  constructor(public cfg: ChainConfig, private store?: Store) {
    super();
    this.checkSupplyCap();
    const stored = store?.loadBlocks() ?? [];
    if (stored.length === 0) {
      this.reset([this.genesis()], this.genesisState(), BigInt(cfg.initialDifficulty));
      store?.writeBlocks(this.chain);
      return;
    }
    if (stored[0].hash !== this.genesis().hash) {
      throw new Error('La base contient une autre chaîne (genesis différent). Supprimez DB_PATH ou restaurez la config.');
    }
    const { state, work } = this.validateChain(stored, Infinity);
    this.reset(stored, state, work);
  }

  private premine(): bigint { return BigInt(this.cfg.premineAmount) * UNIT(this.cfg); }

  /** Garantit à la configuration que premine + toutes les récompenses possibles ≤ maxSupply. */
  private checkSupplyCap() {
    if (this.premine() > 0n && !isValidAddress(this.cfg.premineAddress)) {
      throw new Error('premineAddress invalide dans shared/src/config.ts : mettez votre adresse publique nvc… (jamais la clé privée).');
    }
    // après 64 halvings la récompense vaut 0 : supply(64 ères) est l'émission totale possible
    const max = this.supply(64 * this.cfg.halvingInterval);
    if (max > BigInt(this.cfg.maxSupply) * UNIT(this.cfg)) throw new Error(`Config incohérente : l'émission totale possible (${max} unités) dépasse maxSupply`);
  }

  /** Bloc genesis déterministe : dérivé uniquement de la configuration, exempté de PoW. Porte le premine. */
  genesis(): Block {
    const txs = this.premine() > 0n ? [makeCoinbase(this.cfg.premineAddress, this.premine(), 0, this.cfg.genesisTimestamp)] : [];
    const header = {
      height: 0, previousHash: '0'.repeat(64), timestamp: this.cfg.genesisTimestamp,
      merkleRoot: merkleRoot([sha256Hex(this.cfg.genesisMessage), ...txs.map((t) => t.hash)]),
      difficulty: this.cfg.initialDifficulty, nonce: 0, miner: COINBASE,
    };
    return { ...header, hash: blockHash(header), transactions: txs };
  }

  private genesisState(): State {
    const s = new State();
    if (this.premine() > 0n) s.credit(this.cfg.premineAddress, this.premine());
    return s;
  }

  get tip() { return this.chain[this.chain.length - 1]; }
  get height() { return this.tip.height; }
  getBlock(hashOrHeight: string): Block | undefined {
    return /^\d+$/.test(hashOrHeight) ? this.chain[Number(hashOrHeight)] : this.byHash.get(hashOrHeight);
  }

  /** Récompense de bloc avec halving : initial >> (height / halvingInterval). */
  reward(height: number): bigint {
    const halvings = Math.floor(height / this.cfg.halvingInterval);
    return halvings >= 64 ? 0n : (BigInt(this.cfg.initialReward) * UNIT(this.cfg)) >> BigInt(halvings);
  }

  /** Masse monétaire émise jusqu'à la hauteur incluse (premine du genesis compris). */
  supply(height = this.height): bigint {
    let total = this.premine();
    for (let start = 1; start <= height; ) {
      const end = Math.min(height, (Math.floor(start / this.cfg.halvingInterval) + 1) * this.cfg.halvingInterval - 1);
      total += BigInt(end - start + 1) * this.reward(start);
      start = end + 1;
    }
    return total;
  }

  /**
   * Difficulté attendue pour le bloc suivant `chain` (réajustée à chaque bloc).
   * newDiff = somme(difficultés de la fenêtre) * tempsCible / tempsRéel, bornée par maxAdjustFactor.
   * Le genesis est exclu de la fenêtre car son horodatage est fixe.
   */
  nextDifficulty(chain: Block[] = this.chain, len = chain.length): number {
    const last = chain[len - 1];
    const n = Math.min(this.cfg.difficultyWindow, len - 2);
    if (n < 1) return last.difficulty;
    const first = chain[len - 1 - n];
    let work = 0n;
    for (let i = len - n; i < len; i++) work += BigInt(chain[i].difficulty);
    const actual = BigInt(Math.max(1, last.timestamp - first.timestamp));
    let next = (work * BigInt(this.cfg.targetBlockTime * 1000)) / actual;
    const f = BigInt(this.cfg.maxAdjustFactor);
    const lo = BigInt(last.difficulty) / f, hi = BigInt(last.difficulty) * f;
    next = next < lo ? lo : next > hi ? hi : next;
    return Number(next < BigInt(this.cfg.minDifficulty) ? BigInt(this.cfg.minDifficulty) : next);
  }

  /** Valide un bloc contre son prédécesseur et l'état ; renvoie le nouvel état sans modifier l'original. */
  validateBlock(block: unknown, chain: Block[], len: number, state: State, now = Date.now()): State {
    assertBlockShape(block);
    const prev = chain[len - 1];
    const difficulty = this.nextDifficulty(chain, len);
    const err = (m: string) => { throw new ValidationError(`Bloc #${block.height} refusé : ${m}`); };
    if (block.height !== prev.height + 1) err('hauteur incorrecte');
    if (block.previousHash !== prev.hash) err('hash précédent incorrect');
    if (block.timestamp < prev.timestamp) err('horodatage antérieur au bloc précédent');
    if (block.timestamp > now + this.cfg.maxFutureDrift * 1000) err('horodatage dans le futur');
    if (block.difficulty !== difficulty) err(`difficulté incorrecte (attendue ${difficulty})`);
    if (!isValidAddress(block.miner)) err('adresse du mineur invalide');
    if (blockHash(block) !== block.hash) err('hash incorrect');
    if (block.signature !== undefined) {
      // Proof of Authority : bloc signé par l'autorité du réseau au lieu d'être miné
      if (!this.cfg.authorityPublicKey) err('validation par autorité non activée sur ce réseau');
      if (!verifyBlockSignature(block.hash, block.signature, this.cfg.authorityPublicKey)) err('signature d’autorité invalide');
    } else if (!meetsTarget(block.hash, block.difficulty)) err('preuve de travail insuffisante');
    const txs = block.transactions;
    if (txs.length < 1 || txs.length > this.cfg.maxTxPerBlock + 1) err('nombre de transactions invalide');
    if (merkleRoot(txs.map((t) => t.hash)) !== block.merkleRoot) err('racine de Merkle incorrecte');
    if (new Set(txs.map((t) => t.hash)).size !== txs.length) err('transaction dupliquée');

    const next = state.clone();
    let fees = 0n;
    for (const tx of txs.slice(1)) {
      try { next.applyTx(tx, this.cfg, now, block.timestamp); } catch (e) { err(`tx ${tx.hash.slice(0, 12)}… ${(e as Error).message}`); }
      fees += BigInt(tx.fee);
    }
    const cb = txs[0];
    const expected = this.reward(block.height) + fees;
    if (cb.from !== COINBASE || cb.to !== block.miner || cb.fee !== '0' || cb.publicKey !== '' || cb.signature !== ''
      || cb.nonce !== block.height || txHash(cb) !== cb.hash) err('coinbase invalide');
    if (BigInt(cb.amount) !== expected) err(`récompense incorrecte (attendue ${expected})`);
    next.credit(cb.to, expected);
    return next;
  }

  /** Valide une chaîne complète depuis le genesis. */
  validateChain(blocks: Block[], now = Date.now()): { state: State; work: bigint } {
    if (!Array.isArray(blocks) || blocks.length === 0) throw new ValidationError('Chaîne vide');
    const g = blocks[0];
    const G = this.genesis();
    // le hash du header couvre la racine de Merkle, donc chaque tx du genesis ; on vérifie quand même tx par tx
    if (g?.hash !== G.hash || blockHash(g) !== g.hash || !Array.isArray(g.transactions) || g.transactions.length !== G.transactions.length
      || g.transactions.some((t, i) => t?.hash !== G.transactions[i].hash || txHash(t) !== t.hash || t.signature !== '')) throw new ValidationError('Genesis différent');
    let state = this.genesisState();
    let work = BigInt(blocks[0].difficulty);
    for (let i = 1; i < blocks.length; i++) {
      state = this.validateBlock(blocks[i], blocks, i, state, now);
      work += BigInt(blocks[i].difficulty);
    }
    return { state, work };
  }

  /** Ajoute un bloc qui prolonge la pointe. */
  addBlock(block: Block): void {
    if (this.byHash.has(block?.hash)) throw new ValidationError('Bloc déjà connu');
    const state = this.validateBlock(block, this.chain, this.chain.length, this.state);
    this.store?.writeBlocks([block]);
    this.chain.push(block);
    this.byHash.set(block.hash, block);
    this.state = state;
    this.totalWork += BigInt(block.difficulty);
    this.emit('block', block);
  }

  /** Remplace la chaîne si la candidate est valide et a plus de travail cumulé. Renvoie les tx orphelines. */
  replaceChain(blocks: Block[]): Transaction[] {
    const { state, work } = this.validateChain(blocks);
    if (work <= this.totalWork) throw new ValidationError('Chaîne candidate avec moins de travail cumulé');
    let fork = 0;
    while (fork < Math.min(blocks.length, this.chain.length) && blocks[fork].hash === this.chain[fork].hash) fork++;
    const newHashes = new Set(blocks.slice(fork).flatMap((b) => b.transactions.map((t) => t.hash)));
    const orphaned = this.chain.slice(fork).flatMap((b) => b.transactions.slice(1)).filter((t) => !newHashes.has(t.hash));
    this.store?.writeBlocks(blocks.slice(fork));
    this.reset(blocks, state, work);
    this.emit('reorg', { fork, height: this.height });
    return orphaned;
  }

  private reset(blocks: Block[], state: State, work: bigint) {
    this.chain = blocks;
    this.state = state;
    this.totalWork = work;
    this.byHash = new Map(blocks.map((b) => [b.hash, b]));
  }

  /** Prépare un bloc à miner (sans nonce valide). */
  template(miner: string, txs: Transaction[]): Block {
    const height = this.height + 1;
    const timestamp = Math.max(Date.now(), this.tip.timestamp);
    const fees = txs.reduce((s, t) => s + BigInt(t.fee), 0n);
    const all = [makeCoinbase(miner, this.reward(height) + fees, height, timestamp), ...txs];
    return {
      height, previousHash: this.tip.hash, timestamp, merkleRoot: merkleRoot(all.map((t) => t.hash)),
      difficulty: this.nextDifficulty(), nonce: 0, miner, hash: '', transactions: all,
    };
  }
}
