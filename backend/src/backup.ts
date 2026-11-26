import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Copie cohérente de la base (même nœud en marche, grâce à VACUUM INTO) ; garde les `keep` plus récentes. */
export function backupDb(dbPath: string, dir: string, keep = 14): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `node-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try { db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`); } finally { db.close(); }
  const old = readdirSync(dir).filter((f) => /^node-.*\.db$/.test(f)).sort().reverse().slice(keep);
  for (const f of old) rmSync(join(dir, f));
  return file;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url))); } catch { /* pas de .env */ }
  const db = process.env.DB_PATH ?? fileURLToPath(new URL('../../data/node.db', import.meta.url));
  const dir = process.env.BACKUP_DIR ?? fileURLToPath(new URL('../../data/backups', import.meta.url));
  console.log('Sauvegarde :', backupDb(db, dir));
}
