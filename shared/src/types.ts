/** Montants : chaînes d'entiers en unités (10^-8 NVC) pour rester exactes en JSON. */
export interface Transaction {
  hash: string;
  from: string; // adresse ou 'COINBASE'
  to: string;
  amount: string;
  fee: string;
  nonce: number;
  timestamp: number;
  publicKey: string; // hex, vide pour coinbase
  signature: string; // hex, vide pour coinbase
  /** Libellé optionnel (1 à 140 caractères), signé avec la tx et visible publiquement. */
  memo?: string;
  /** Opération NFT optionnelle (création numérotée ou transfert). Le montant est alors '0'. */
  nft?: NftOp;
}

export interface NftOp {
  op: 'mint' | 'transfer';
  /** mint : sha256(créateur|collection|édition) ; transfer : identifiant existant */
  id: string;
  collection?: string;
  name?: string;
  /** sha256 de l'image (preuve d'authenticité du visuel) */
  image?: string;
  edition?: number;
  supply?: number;
}

export interface BlockHeader {
  height: number;
  previousHash: string;
  timestamp: number;
  merkleRoot: string;
  difficulty: number;
  nonce: number;
  miner: string;
}

export interface Block extends BlockHeader {
  hash: string;
  transactions: Transaction[];
  /** Proof of Authority : signature ed25519 du hash par la clé d'autorité (remplace la preuve de travail). */
  signature?: string;
}

export type UnsignedTx = Omit<Transaction, 'hash' | 'signature'>;
