import { sha1 } from '@noble/hashes/legacy.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

export const PASSWORD_MIN = 12;
/** Borne haute généreuse (phrases de passe autorisées) ; au-delà on refuse explicitement, sans jamais tronquer. */
export const PASSWORD_MAX = 1024;

// Mots de passe parmi les plus utilisés (dont variantes françaises) : refusés même s'ils font 12 caractères.
const COMMON = new Set(`123456789012 1234567890123 azertyuiop123 azertyuiopqsd motdepasse123 motdepasse1234 password1234 password12345
passwordpassword qwertyuiop123 iloveyou1234 jetaime12345 soleil123456 bonjour12345 doudou123456 marseille1234 chocolat1234
administrator admin1234567 adminadmin123 novacoin1234 novacoin12345 bitcoin12345 changeme1234 welcome12345 football1234
000000000000 111111111111 123123123123 abcdefghijkl abcdefgh1234 1q2w3e4r5t6y qwerty123456 azerty123456 motdepasse12`.split(/\s+/));

/** Raisons de refus (vide = accepté). Vérification locale, instantanée. */
export function passwordProblems(pw: string, context: string[] = []): string[] {
  const out: string[] = [];
  if (pw.length < PASSWORD_MIN) out.push(`au moins ${PASSWORD_MIN} caractères (une phrase de plusieurs mots est idéale)`);
  if (pw.length > PASSWORD_MAX) out.push(`au plus ${PASSWORD_MAX} caractères`);
  const low = pw.toLowerCase();
  if (COMMON.has(low)) out.push('ce mot de passe est trop courant');
  if (/^(.)\1+$/.test(pw)) out.push('pas un seul caractère répété');
  if (new Set(pw).size < 5 && pw.length >= PASSWORD_MIN) out.push('trop peu de caractères différents');
  if (context.some((c) => c && c.length >= 4 && low.includes(c.toLowerCase()))) out.push('ne doit pas contenir votre identifiant ou adresse');
  return out;
}

/**
 * Nombre d'apparitions du mot de passe dans des fuites connues (Have I Been Pwned, k-anonymat :
 * seuls les 5 premiers caractères du SHA-1 quittent l'appareil). Renvoie null si le service est injoignable.
 */
export async function pwnedCount(pw: string, fetcher: typeof fetch = fetch): Promise<number | null> {
  const h = bytesToHex(sha1(utf8ToBytes(pw))).toUpperCase();
  try {
    const res = await fetcher(`https://api.pwnedpasswords.com/range/${h.slice(0, 5)}`, { headers: { 'Add-Padding': 'true' } });
    if (!res.ok) return null;
    for (const line of (await res.text()).split('\n')) {
      const [suffix, count] = line.trim().split(':');
      if (suffix === h.slice(5)) return Number(count) || 0;
    }
    return 0;
  } catch {
    return null;
  }
}
