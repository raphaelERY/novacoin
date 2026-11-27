import { ed25519 } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { generateMnemonic, mnemonicToSeedSync, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { CONFIG } from './config';
import type { BlockHeader, Transaction, UnsignedTx } from './types';

export const sha256Hex = (s: string) => bytesToHex(sha256(utf8ToBytes(s)));
export const COINBASE = 'COINBASE';
const HEX64 = /^[0-9a-f]{64}$/;

/** Adresse = prefix + 40 hex (sha256(pubkey)[0..20]) + 8 hex de checksum. */
export function addressFromPublicKey(publicKeyHex: string): string {
  const body = sha256Hex(publicKeyHex).slice(0, 40);
  return CONFIG.addressPrefix + body + sha256Hex(body).slice(0, 8);
}

export function isValidAddress(addr: unknown): addr is string {
  if (typeof addr !== 'string' || !/^nvc[0-9a-f]{48}$/.test(addr)) return false;
  const body = addr.slice(3, 43);
  return sha256Hex(body).slice(0, 8) === addr.slice(43);
}

export interface KeyPair { privateKey: string; publicKey: string; address: string; }

export function keyPairFromPrivateKey(privateKeyHex: string): KeyPair {
  const pk = privateKeyHex.trim().toLowerCase();
  if (!HEX64.test(pk)) throw new Error('Clé privée invalide (64 caractères hex attendus)');
  const publicKey = bytesToHex(ed25519.getPublicKey(hexToBytes(pk)));
  return { privateKey: pk, publicKey, address: addressFromPublicKey(publicKey) };
}

export const newMnemonic = () => generateMnemonic(wordlist, 128);

/** Clé ed25519 = 32 premiers octets de la graine BIP39 (dérivation simple, non HD). */
export function keyPairFromMnemonic(mnemonic: string): KeyPair {
  const m = mnemonic.trim().toLowerCase().split(/\s+/).join(' ');
  if (!validateMnemonic(m, wordlist)) throw new Error('Phrase de récupération invalide');
  return keyPairFromPrivateKey(bytesToHex(mnemonicToSeedSync(m).slice(0, 32)));
}

/** Sérialisation canonique d'une transaction (sans hash ni signature). */
export function txPayload(tx: UnsignedTx): string {
  if (tx.nft) {
    // format distinct (préfixe « nft| », JSON non ambigu) : une signature de virement ne peut pas valoir pour un NFT, et inversement
    const n = tx.nft;
    return 'nft|' + JSON.stringify([tx.from, tx.to, tx.amount, tx.fee, tx.nonce, tx.timestamp, tx.publicKey, tx.memo ?? null,
      [n.op, n.id, n.collection ?? null, n.name ?? null, n.image ?? null, n.edition ?? null, n.supply ?? null]]);
  }
  const base = [tx.from, tx.to, tx.amount, tx.fee, tx.nonce, tx.timestamp, tx.publicKey].join('|');
  // le libellé est ajouté en dernier et seulement s'il existe : les tx sans libellé gardent leur hash d'origine
  return tx.memo ? `${base}|${tx.memo}` : base;
}

export const txHash = (tx: UnsignedTx) => sha256Hex(txPayload(tx));

/** Identifiant d'un NFT : unique par créateur, collection et numéro d'édition (empêche les doublons et l'usurpation). */
export const nftId = (creator: string, collection: string, edition: number) => sha256Hex(`${creator}|${collection}|${edition}`);

export function signTransaction(tx: Omit<UnsignedTx, 'publicKey'>, privateKeyHex: string): Transaction {
  const kp = keyPairFromPrivateKey(privateKeyHex);
  if (kp.address !== tx.from) throw new Error("La clé ne correspond pas à l'adresse émettrice");
  const unsigned: UnsignedTx = { ...tx, publicKey: kp.publicKey };
  if (!unsigned.memo) delete unsigned.memo; // pas de champ vide : il serait refusé par les nœuds
  if (!unsigned.nft) delete unsigned.nft;
  const hash = txHash(unsigned);
  const signature = bytesToHex(ed25519.sign(hexToBytes(hash), hexToBytes(kp.privateKey)));
  return { ...unsigned, hash, signature };
}

export function verifyTxSignature(tx: Transaction): boolean {
  try {
    if (!HEX64.test(tx.publicKey) || !/^[0-9a-f]{128}$/.test(tx.signature)) return false;
    if (addressFromPublicKey(tx.publicKey) !== tx.from) return false;
    if (txHash(tx) !== tx.hash) return false; // la signature porte sur le hash : il doit couvrir les champs actuels
    return ed25519.verify(hexToBytes(tx.signature), hexToBytes(tx.hash), hexToBytes(tx.publicKey));
  } catch {
    return false;
  }
}

export function merkleRoot(hashes: string[]): string {
  if (hashes.length === 0) return sha256Hex('');
  let level = hashes;
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) next.push(sha256Hex(level[i] + (level[i + 1] ?? level[i])));
    level = next;
  }
  return level[0];
}

/** Préfixe du header ; le hash du bloc = sha256(prefix + nonce). Utilisé aussi par les workers de minage. */
export function headerPrefix(h: Omit<BlockHeader, 'nonce'>): string {
  return [h.height, h.previousHash, h.timestamp, h.merkleRoot, h.difficulty, h.miner, ''].join('|');
}

export const blockHash = (h: BlockHeader) => sha256Hex(headerPrefix(h) + h.nonce);

/** Proof of Authority : signe le hash d'un bloc avec la clé d'autorité. */
export const signBlockHash = (hash: string, privateKeyHex: string) => bytesToHex(ed25519.sign(hexToBytes(hash), hexToBytes(privateKeyHex)));
export function verifyBlockSignature(hash: string, signature: string, publicKeyHex: string): boolean {
  try { return /^[0-9a-f]{128}$/.test(signature) && ed25519.verify(hexToBytes(signature), hexToBytes(hash), hexToBytes(publicKeyHex)); }
  catch { return false; }
}

export const MAX_TARGET = 2n ** 256n - 1n;
export const targetFor = (difficulty: number) => MAX_TARGET / BigInt(difficulty);
export const meetsTarget = (hashHex: string, difficulty: number) => BigInt('0x' + hashHex) <= targetFor(difficulty);
