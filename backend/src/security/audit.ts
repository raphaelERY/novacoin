import { appendFileSync, chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Journal de sécurité (une ligne JSON par événement) : connexions, échecs, actions admin, abus.
 * Ne contient JAMAIS de mot de passe, code 2FA, cookie ou jeton : seuls les champs listés ici passent.
 */
type Field = 'ip' | 'action' | 'detail' | 'count';
let file: string | null = null;
const failures: number[] = [];

export function initAudit(path: string | null) {
  file = path;
  if (!path) return;
  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(path)) appendFileSync(path, '', { mode: 0o600 });
  chmodSync(path, 0o600);
}

export function audit(event: string, fields: Partial<Record<Field, string | number>> = {}) {
  const safe: Record<string, string> = {};
  for (const k of ['ip', 'action', 'detail', 'count'] as Field[]) if (fields[k] !== undefined) safe[k] = String(fields[k]).slice(0, 200);
  const line = JSON.stringify({ t: new Date().toISOString(), event, ...safe });
  console.log('[audit]', line);
  if (file) { try { appendFileSync(file, line + '\n'); } catch { /* disque plein : le service continue */ } }
  if (event === 'admin_login_fail') {
    const now = Date.now();
    failures.push(now);
    while (failures.length && now - failures[0] > 15 * 60_000) failures.shift();
    // alerte surveillable : journalctl -u nova-node | grep ALERTE
    if (failures.length === 5 || failures.length % 20 === 0) console.warn(`[ALERTE] ${failures.length} échecs de connexion admin en 15 min`);
  }
}
