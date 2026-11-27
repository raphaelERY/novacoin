import {
  COINBASE, isValidAddress, lockedPremine, nftId, txHash, verifyTxSignature,
  type Block, type ChainConfig, type NftOp, type Transaction,
} from '@nova/shared';

/** Erreur de consensus : donnée refusée, message exposable au client. */
export class ValidationError extends Error {}

const fail = (msg: string): never => { throw new ValidationError(msg); };
const AMOUNT = /^(0|[1-9]\d{0,29})$/;
const HEX64 = /^[0-9a-f]{64}$/;
const isInt = (n: unknown, min = 0) => Number.isSafeInteger(n) && (n as number) >= min;

/** Contrôle de forme strict : protège contre les entrées malformées (API comme P2P). */
export function assertTxShape(tx: unknown): asserts tx is Transaction {
  const t = tx as Record<string, unknown>;
  if (!t || typeof t !== 'object' || Array.isArray(t)) fail('Transaction malformée');
  const keys = ['hash', 'from', 'to', 'amount', 'fee', 'nonce', 'timestamp', 'publicKey', 'signature'];
  const extra = ('memo' in t ? 1 : 0) + ('nft' in t ? 1 : 0);
  if (Object.keys(t).length !== keys.length + extra || !keys.every((k) => k in t)) fail('Champs de transaction invalides');
  if ('nft' in t) assertNftShape(t.nft);
  if ('memo' in t && (typeof t.memo !== 'string' || t.memo.length < 1 || t.memo.length > 140 || /[\u0000-\u001f\u007f]/.test(t.memo))) {
    fail('Libellé invalide (1 à 140 caractères, sans caractère de contrôle)');
  }
  for (const k of ['hash', 'from', 'to', 'amount', 'fee', 'publicKey', 'signature']) if (typeof t[k] !== 'string') fail(`Champ ${k} invalide`);
  if (!HEX64.test(t.hash as string)) fail('Hash de transaction invalide');
  if (!AMOUNT.test(t.amount as string) || !AMOUNT.test(t.fee as string)) fail('Montant invalide (entier en unités attendu)');
  if (!isInt(t.nonce) || !isInt(t.timestamp)) fail('Nonce ou horodatage invalide');
}

const TEXT = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);

function assertNftShape(n: unknown): asserts n is NftOp {
  const x = n as Record<string, unknown>;
  if (!x || typeof x !== 'object' || Array.isArray(x)) fail('NFT malformé');
  if (typeof x.id !== 'string' || !HEX64.test(x.id)) fail('Identifiant de NFT invalide');
  if (x.op === 'transfer') { if (Object.keys(x).length !== 2) fail('Transfert de NFT : champs inattendus'); return; }
  if (x.op !== 'mint') fail('Opération NFT inconnue');
  const keys = ['op', 'id', 'collection', 'name', 'image', 'edition', 'supply'];
  if (Object.keys(x).length !== keys.length || !keys.every((k) => k in x)) fail('Création de NFT : champs invalides');
  if (!TEXT(x.collection, 60) || !TEXT(x.name, 80)) fail('Nom ou collection de NFT invalide');
  if (typeof x.image !== 'string' || !HEX64.test(x.image)) fail('Empreinte d’image invalide');
  if (!isInt(x.supply, 1) || (x.supply as number) > 1_000_000 || !isInt(x.edition, 1) || (x.edition as number) > (x.supply as number)) fail('Numéro d’édition invalide');
}

export function assertBlockShape(b: unknown): asserts b is Block {
  const x = b as Record<string, unknown>;
  if (!x || typeof x !== 'object' || Array.isArray(x)) fail('Bloc malformé');
  for (const k of ['height', 'timestamp', 'difficulty', 'nonce']) if (!isInt(x[k])) fail(`Champ ${k} invalide`);
  for (const k of ['hash', 'previousHash', 'merkleRoot']) if (typeof x[k] !== 'string' || !HEX64.test(x[k] as string)) fail(`Champ ${k} invalide`);
  if ('signature' in x && (typeof x.signature !== 'string' || !/^[0-9a-f]{128}$/.test(x.signature))) fail('Signature de bloc invalide');
  if (typeof x.miner !== 'string') fail('Mineur invalide');
  if (!Array.isArray(x.transactions)) fail('Transactions manquantes');
  (x.transactions as unknown[]).forEach(assertTxShape);
}

/** État des comptes (modèle à comptes + nonce, comme Ethereum). */
export interface NftRecord { id: string; owner: string; creator: string; collection: string; name: string; image: string; edition: number; supply: number }

export class State {
  constructor(
    public balances = new Map<string, bigint>(),
    public nonces = new Map<string, number>(),
    public nfts = new Map<string, NftRecord>(),
    /** taille déclarée de chaque collection (créateur|collection) : fixée à la première édition */
    public collections = new Map<string, number>(),
  ) {}
  balance = (a: string) => this.balances.get(a) ?? 0n;
  nonce = (a: string) => this.nonces.get(a) ?? 0;
  // shortcut: copie complète de l'état par bloc validé (O(comptes)), passer à un overlay si des millions de comptes
  clone() { return new State(new Map(this.balances), new Map(this.nonces), new Map(this.nfts), new Map(this.collections)); }

  credit(a: string, v: bigint) { this.balances.set(a, this.balance(a) + v); }

  /** Valide puis applique une transaction signée. Lève ValidationError sinon. */
  /** `at` = horodatage du bloc qui contient la tx (sert au déblocage du premine). */
  applyTx(tx: Transaction, cfg: ChainConfig, now = Date.now(), at = now) {
    validateTx(tx, this, cfg, now, at);
    const cost = BigInt(tx.amount) + BigInt(tx.fee);
    this.balances.set(tx.from, this.balance(tx.from) - cost);
    this.nonces.set(tx.from, this.nonce(tx.from) + 1);
    this.credit(tx.to, BigInt(tx.amount));
    const n = tx.nft;
    if (n?.op === 'mint') {
      this.collections.set(`${tx.from}|${n.collection}`, n.supply!);
      this.nfts.set(n.id, { id: n.id, owner: tx.to, creator: tx.from, collection: n.collection!, name: n.name!, image: n.image!, edition: n.edition!, supply: n.supply! });
    } else if (n?.op === 'transfer') {
      this.nfts.set(n.id, { ...this.nfts.get(n.id)!, owner: tx.to }); // nouvel objet : les états clonés restent indépendants
    }
  }
}

/** Règles d'une transaction utilisateur par rapport à un état donné. */
export function validateTx(tx: Transaction, state: State, cfg: ChainConfig, now = Date.now(), at = now) {
  assertTxShape(tx);
  if (tx.from === COINBASE) fail('Coinbase interdite hors position 0');
  if (!isValidAddress(tx.from) || !isValidAddress(tx.to)) fail('Adresse invalide');
  const n = tx.nft;
  if (n) {
    if (tx.amount !== '0') fail('Une opération NFT ne transfère pas de NVC (montant 0)');
    if (n.op === 'transfer') {
      if (tx.from === tx.to) fail('Envoi vers soi-même interdit');
      const cur = state.nfts.get(n.id);
      if (!cur) fail('NFT inconnu');
      if (cur!.owner !== tx.from) fail('Vous ne possédez pas ce NFT');
    } else {
      if (state.nfts.has(n.id)) fail('Ce NFT existe déjà');
      if (n.id !== nftId(tx.from, n.collection!, n.edition!)) fail('Identifiant de NFT incorrect');
      const size = state.collections.get(`${tx.from}|${n.collection}`);
      if (size !== undefined && size !== n.supply) fail(`Collection limitée à ${size} exemplaires`);
    }
  } else {
    if (tx.from === tx.to) fail('Envoi vers soi-même interdit');
    if (BigInt(tx.amount) <= 0n) fail('Le montant doit être positif');
  }
  if (BigInt(tx.fee) < BigInt(cfg.minFee)) fail(`Frais insuffisants (minimum ${cfg.minFee} unités)`);
  if (tx.timestamp > now + cfg.maxFutureDrift * 1000) fail('Horodatage dans le futur');
  if (txHash(tx) !== tx.hash) fail('Hash de transaction incorrect');
  if (!verifyTxSignature(tx)) fail('Signature invalide');
  if (tx.nonce !== state.nonce(tx.from)) fail(`Nonce invalide (attendu ${state.nonce(tx.from)}, reçu ${tx.nonce})`);
  if (state.balance(tx.from) < BigInt(tx.amount) + BigInt(tx.fee)) fail('Solde insuffisant');
  if (tx.from === cfg.premineAddress && state.balance(tx.from) - BigInt(tx.amount) - BigInt(tx.fee) < lockedPremine(cfg, at)) {
    fail('Montant bloqué : cette part du premine n’est pas encore libérée (vesting)');
  }
}

export function makeCoinbase(to: string, amount: bigint, height: number, timestamp: number): Transaction {
  const t = { from: COINBASE, to, amount: amount.toString(), fee: '0', nonce: height, timestamp, publicKey: '' };
  return { ...t, hash: txHash(t), signature: '' };
}
