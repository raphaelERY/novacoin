import { CONFIG } from './config';
import { sha256Hex } from './crypto';

// Adresse dérivée d'un texte et non d'une clé publique : personne ne détient sa clé, les NVC envoyés y sont brûlés.
const body = sha256Hex('novacoin|annuaire-des-pseudos').slice(0, 40);
export const NAMES_ADDRESS = CONFIG.addressPrefix + body + sha256Hex(body).slice(0, 8);
/** Coût d'un pseudo : 1 unité (0,00000001 NVC) envoyée au registre, plus les frais réseau. */
export const NAME_COST = 1n;
export const NAME_RE = /^[a-z0-9_]{3,20}$/;
export const normName = (s: string) => s.trim().replace(/^@/, '').toLowerCase();

/** Pseudo demandé par une transaction (virement vers le registre avec le libellé « @pseudo »), sinon null. */
export function claimedName(tx: { to: string; memo?: string }): string | null {
  if (tx.to !== NAMES_ADDRESS || !tx.memo?.startsWith('@')) return null;
  const n = tx.memo.slice(1);
  return NAME_RE.test(n) ? n : null;
}

/**
 * Annuaire calculé depuis les transactions confirmées, dans l'ordre de la chaîne :
 * premier arrivé, premier servi, un seul pseudo par compte. Chaque nœud obtient donc le même résultat.
 */
export function buildDirectory(txs: Iterable<{ from: string; to: string; memo?: string }>) {
  const byName = new Map<string, string>(), byAddr = new Map<string, string>();
  for (const t of txs) {
    const n = claimedName(t);
    if (n && !byName.has(n) && !byAddr.has(t.from)) { byName.set(n, t.from); byAddr.set(t.from, n); }
  }
  return { byName, byAddr };
}
