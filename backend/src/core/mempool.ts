import type { ChainConfig, Transaction } from '@nova/shared';
import { State, ValidationError, assertTxShape, validateTx } from './validation';

/**
 * Transactions en attente. Une tx n'est acceptée que si elle est valide une fois
 * appliquée après toutes les tx en attente du même émetteur (nonce séquentiel,
 * solde suffisant) : c'est la protection contre la double dépense avant confirmation.
 */
export class Mempool {
  txs = new Map<string, Transaction>();
  constructor(private cfg: ChainConfig, private maxSize = 5000) {}

  /** État confirmé + tx en attente de cet émetteur appliquées dans l'ordre des nonces. */
  private pendingState(base: State, from: string): State {
    const s = new State(new Map([[from, base.balance(from)]]), new Map([[from, base.nonce(from)]]), new Map(base.nfts), new Map(base.collections));
    for (const t of this.bySender(from)) s.applyTx(t, this.cfg);
    return s;
  }

  bySender(addr: string) {
    return [...this.txs.values()].filter((t) => t.from === addr).sort((a, b) => a.nonce - b.nonce);
  }

  add(tx: unknown, base: State): Transaction {
    assertTxShape(tx);
    if (this.txs.has(tx.hash)) throw new ValidationError('Transaction déjà en attente');
    if (this.txs.size >= this.maxSize) throw new ValidationError('Mempool pleine');
    validateTx(tx, this.pendingState(base, tx.from), this.cfg);
    this.txs.set(tx.hash, tx);
    return tx;
  }

  nextNonce(addr: string, base: State) { return base.nonce(addr) + this.bySender(addr).length; }

  pendingFor(addr: string) { return [...this.txs.values()].filter((t) => t.from === addr || t.to === addr); }

  /** Après un nouveau bloc ou une réorganisation : ne garde que les tx encore valides (+ orphelines). */
  revalidate(base: State, extra: Transaction[] = []) {
    const all = [...this.txs.values(), ...extra].sort((a, b) => a.nonce - b.nonce);
    this.txs.clear();
    for (const t of all) { try { this.add(t, base); } catch { /* confirmée ou devenue invalide */ } }
  }

  /** Sélection gloutonne par frais décroissants, en respectant l'ordre des nonces par émetteur. */
  select(base: State, max = this.cfg.maxTxPerBlock): Transaction[] {
    const state = base.clone();
    const left = [...this.txs.values()].sort((a, b) => (BigInt(b.fee) > BigInt(a.fee) ? 1 : BigInt(b.fee) < BigInt(a.fee) ? -1 : a.nonce - b.nonce));
    const out: Transaction[] = [];
    for (let progress = true; progress && out.length < max; ) {
      progress = false;
      for (let i = 0; i < left.length && out.length < max; i++) {
        try { state.applyTx(left[i], this.cfg); out.push(left.splice(i--, 1)[0]); progress = true; } catch { /* nonce pas encore atteignable */ }
      }
    }
    return out;
  }
}
