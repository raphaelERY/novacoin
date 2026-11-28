import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { addressFromPublicKey, keyPairFromPrivateKey, sha256Hex } from './crypto';

/**
 * Simulateur de trading (DÉMO) : prix fictifs, argent fictif, sans aucun lien avec le NVC réel.
 * Chaque requête qui modifie un compte démo est signée avec la clé du wallet : personne ne peut agir à la place d'un autre.
 */
export interface DemoRequest { address: string; publicKey: string; ts: number; action: string; payload: unknown; signature: string }

const digest = (r: Omit<DemoRequest, 'signature' | 'publicKey'>) => sha256Hex('nvc-demo|' + JSON.stringify([r.action, r.payload, r.ts, r.address]));

export function signDemo(action: string, payload: unknown, privateKey: string): DemoRequest {
  const kp = keyPairFromPrivateKey(privateKey), ts = Date.now();
  const r = { address: kp.address, ts, action, payload };
  return { ...r, publicKey: kp.publicKey, signature: bytesToHex(ed25519.sign(hexToBytes(digest(r)), hexToBytes(kp.privateKey))) };
}

/** Adresse de l'auteur si la signature est valide et récente (≤ 60 s), sinon null. */
export function verifyDemo(r: DemoRequest, now = Date.now()): string | null {
  try {
    if (typeof r?.action !== 'string' || !Number.isSafeInteger(r.ts) || Math.abs(now - r.ts) > 60_000) return null;
    if (!/^[0-9a-f]{64}$/.test(r.publicKey) || !/^[0-9a-f]{128}$/.test(r.signature) || addressFromPublicKey(r.publicKey) !== r.address) return null;
    return ed25519.verify(hexToBytes(r.signature), hexToBytes(digest(r)), hexToBytes(r.publicKey)) ? r.address : null;
  } catch { return null; }
}
