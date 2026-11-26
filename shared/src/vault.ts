import { argon2idAsync } from '@noble/hashes/argon2.js';

/**
 * Coffre du wallet, côté navigateur uniquement : la clé privée est chiffrée avec
 * AES-256-GCM, la clé AES étant dérivée du mot de passe par Argon2id (sel aléatoire unique).
 * Le mot de passe n'est jamais stocké ni envoyé au serveur.
 */
export interface VaultV1 { v: 1; address: string; salt: string; iv: string; data: string }
export interface VaultV2 {
  v: 2; address: string; salt: string; iv: string; data: string;
  kdf: { alg: 'argon2id'; m: number; t: number; p: number };
}
export type Vault = VaultV1 | VaultV2;
export interface VaultSecret { privateKey: string; mnemonic?: string }

/** Paramètres OWASP (m = 19 MiB, t = 2, p = 1) : ~0,5 s sur PC, quelques secondes sur mobile d'entrée de gamme. */
export const VAULT_KDF = { alg: 'argon2id', m: 19_456, t: 2, p: 1 } as const;

const subtle = () => {
  if (!globalThis.crypto?.subtle) throw new Error('WebCrypto indisponible : ouvrez l’app via https:// ou http://localhost');
  return globalThis.crypto.subtle;
};
const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function aesKey(v: Vault, password: string, salt: Uint8Array): Promise<CryptoKey> {
  if (v.v === 1) {
    // ancien format (PBKDF2) : uniquement pour déchiffrer puis migrer vers Argon2id
    const base = await subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'PBKDF2', salt: salt as BufferSource, iterations: 210_000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  }
  const { m, t, p } = v.kdf;
  const raw = await argon2idAsync(enc.encode(password), salt, { m, t, p, dkLen: 32 });
  try { return await subtle().importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']); }
  finally { raw.fill(0); }
}

export async function sealVault(secret: VaultSecret, address: string, password: string): Promise<VaultV2> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const shell = { v: 2 as const, address, kdf: { ...VAULT_KDF }, salt: b64(salt), iv: b64(iv), data: '' };
  const key = await aesKey(shell, password, salt);
  // l'adresse est authentifiée (AAD) : un coffre ne peut pas être recollé sur une autre adresse
  const data = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(address) }, key, enc.encode(JSON.stringify(secret)));
  return { ...shell, data: b64(data) };
}

export async function openVault(v: Vault, password: string): Promise<VaultSecret> {
  if (v.v === 2 && (v.kdf.alg !== 'argon2id' || v.kdf.m < VAULT_KDF.m || v.kdf.t < 1)) throw new Error('Coffre invalide');
  const key = await aesKey(v, password, unb64(v.salt));
  try {
    const params = v.v === 2 ? { name: 'AES-GCM', iv: unb64(v.iv), additionalData: enc.encode(v.address) } : { name: 'AES-GCM', iv: unb64(v.iv) };
    const plain = await subtle().decrypt(params as AesGcmParams, key, unb64(v.data));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new Error('Mot de passe incorrect');
  }
}
