import pg from 'pg';
import type { Block } from '@nova/shared';

/**
 * Copie durable de la blockchain dans PostgreSQL (ex. Neon, gratuit) pour les hébergeurs dont le disque
 * est effacé au redémarrage (Render gratuit). SQLite local reste la base de travail ; Postgres est la mémoire
 * permanente : chaque bloc y est écrit, et la chaîne y est relue au démarrage puis revalidée entièrement.
 */
export class PgMirror {
  private pool: pg.Pool;
  private queue: Promise<void> = Promise.resolve();
  failures = 0;

  constructor(url: string) {
    // Neon/hébergeurs managés : TLS obligatoire (sslmode dans l'URL) ; une seule connexion suffit
    this.pool = new pg.Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 15_000 });
    this.pool.on('error', (e) => console.error('[pg] connexion perdue :', e.message));
  }

  async init() {
    await this.pool.query('CREATE TABLE IF NOT EXISTS nova_blocks (height INTEGER PRIMARY KEY, hash TEXT NOT NULL, data TEXT NOT NULL)');
    await this.pool.query('CREATE TABLE IF NOT EXISTS nova_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  }

  async load(): Promise<Block[]> {
    const r = await this.pool.query<{ data: string }>('SELECT data FROM nova_blocks ORDER BY height');
    return r.rows.map((x) => JSON.parse(x.data));
  }

  /** Remplace tout à partir de la hauteur du premier bloc (gère les réorganisations), dans une transaction. */
  private async write(blocks: Block[]) {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('DELETE FROM nova_blocks WHERE height >= $1', [blocks[0].height]);
      for (const b of blocks) await c.query('INSERT INTO nova_blocks (height, hash, data) VALUES ($1, $2, $3)', [b.height, b.hash, JSON.stringify(b)]);
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      throw e;
    } finally { c.release(); }
  }

  /** Écritures mises en file (ordre garanti) ; en cas d'échec réseau, nouvelle tentative avec la chaîne complète depuis ce point. */
  save(blocks: Block[]) {
    if (!blocks.length) return;
    this.queue = this.queue.then(async () => {
      for (let attempt = 1; ; attempt++) {
        try { await this.write(blocks); return; } catch (e) {
          this.failures++;
          console.error(`[pg] échec d'écriture (tentative ${attempt}) :`, (e as Error).message);
          if (attempt >= 5) return;
          await new Promise((r) => setTimeout(r, 2000 * attempt));
        }
      }
    });
  }

  async loadKv(): Promise<{ key: string; value: string }[]> {
    return (await this.pool.query<{ key: string; value: string }>('SELECT key, value FROM nova_kv')).rows;
  }

  saveKv(key: string, value: string) {
    this.queue = this.queue.then(async () => {
      for (let attempt = 1; attempt <= 5; attempt++) {
        try {
          await this.pool.query('INSERT INTO nova_kv (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, value]);
          return;
        } catch (e) {
          this.failures++;
          console.error(`[pg] échec d'écriture boutique (tentative ${attempt}) :`, (e as Error).message);
          await new Promise((r) => setTimeout(r, 2000 * attempt));
        }
      }
    });
  }

  /** Attend la fin des écritures en cours (avant l'arrêt du serveur). */
  flush() { return this.queue; }
  close() { return this.pool.end(); }
}
