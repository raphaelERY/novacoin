import { argon2idAsync } from '@noble/hashes/argon2.js';
import { randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Hachage de mot de passe Argon2id au format PHC standard :
 * $argon2id$v=19$m=65536,t=3,p=1$<sel base64>$<hash base64>
 * Sel aléatoire de 16 octets par mot de passe. Implémentation auditée (@noble/hashes), aucun algorithme maison.
 */
export const ADMIN_KDF = { m: 65_536, t: 3, p: 1 }; // 64 MiB : un seul compte admin, coût assumé côté serveur

const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64').replace(/=+$/, '');
const unb64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));

export async function hashPassword(password: string, kdf = ADMIN_KDF): Promise<string> {
  const salt = randomBytes(16);
  const h = await argon2idAsync(password, salt, { ...kdf, dkLen: 32 });
  return `$argon2id$v=19$m=${kdf.m},t=${kdf.t},p=${kdf.p}$${b64(salt)}$${b64(h)}`;
}

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;
export const isPhc = (s: string) => PHC.test(s);

export async function verifyPassword(password: string, phc: string): Promise<boolean> {
  const m = PHC.exec(phc);
  if (!m) return false;
  const [mm, t, p] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mm < 19_456 || mm > 1_048_576 || t < 1 || t > 10 || p < 1 || p > 4) return false; // refuse un hash affaibli ou abusif
  const expected = unb64(m[5]);
  const got = await argon2idAsync(password, unb64(m[4]), { m: mm, t, p, dkLen: expected.length });
  return got.length === expected.length && timingSafeEqual(got, expected);
}
