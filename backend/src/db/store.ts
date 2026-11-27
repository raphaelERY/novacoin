import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Block, Transaction } from '@nova/shared';

export interface TxRow extends Transaction { blockHeight: number; blockHash: string }

/** Persistance SQLite des blocs et d'un index des transactions (pour l'historique). */
export class Store {
  private db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS blocks (
        height INTEGER PRIMARY KEY, hash TEXT NOT NULL UNIQUE, miner TEXT NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS txs (
        hash TEXT PRIMARY KEY, block_height INTEGER NOT NULL, block_hash TEXT NOT NULL, idx INTEGER NOT NULL,
        from_addr TEXT NOT NULL, to_addr TEXT NOT NULL, timestamp INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS txs_from ON txs(from_addr);
      CREATE INDEX IF NOT EXISTS txs_to ON txs(to_addr);
      CREATE INDEX IF NOT EXISTS txs_height ON txs(block_height);
      CREATE INDEX IF NOT EXISTS blocks_miner ON blocks(miner);
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
  }

  loadBlocks(): Block[] {
    return this.db.prepare('SELECT data FROM blocks ORDER BY height').all().map((r) => JSON.parse(r.data as string));
  }

  /** Écrit des blocs en remplaçant tout ce qui existe à partir de la hauteur du premier (gère les réorganisations). */
  writeBlocks(blocks: Block[]) {
    if (!blocks.length) return;
    const from = blocks[0].height;
    const insB = this.db.prepare('INSERT INTO blocks (height, hash, miner, data) VALUES (?, ?, ?, ?)');
    const insT = this.db.prepare(
      'INSERT OR REPLACE INTO txs (hash, block_height, block_hash, idx, from_addr, to_addr, timestamp, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    this.db.exec('BEGIN');
    try {
      this.db.prepare('DELETE FROM blocks WHERE height >= ?').run(from);
      this.db.prepare('DELETE FROM txs WHERE block_height >= ?').run(from);
      for (const b of blocks) {
        insB.run(b.height, b.hash, b.miner, JSON.stringify(b));
        b.transactions.forEach((t, i) => insT.run(t.hash, b.height, b.hash, i, t.from, t.to, t.timestamp, JSON.stringify(t)));
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  private rows(sql: string, ...args: (string | number)[]): TxRow[] {
    return this.db.prepare(sql).all(...args).map((r) => ({
      ...JSON.parse(r.data as string), blockHeight: r.block_height as number, blockHash: r.block_hash as string,
    }));
  }

  getTx(hash: string): TxRow | undefined {
    return this.rows('SELECT * FROM txs WHERE hash = ?', hash)[0];
  }

  txsByAddress(addr: string, limit: number, offset: number): TxRow[] {
    return this.rows(
      'SELECT * FROM txs WHERE from_addr = ? OR to_addr = ? ORDER BY block_height DESC, idx DESC LIMIT ? OFFSET ?',
      addr, addr, limit, offset,
    );
  }

  countTxsByAddress(addr: string): number {
    return Number(this.db.prepare('SELECT COUNT(*) c FROM txs WHERE from_addr = ? OR to_addr = ?').get(addr, addr)!.c);
  }

  latestTxs(limit: number, includeCoinbase: boolean): TxRow[] {
    return this.rows(
      `SELECT * FROM txs ${includeCoinbase ? '' : "WHERE from_addr != 'COINBASE'"} ORDER BY block_height DESC, idx DESC LIMIT ?`,
      limit,
    );
  }

  minedHeights(addr: string, limit: number): number[] {
    return this.db.prepare('SELECT height FROM blocks WHERE miner = ? ORDER BY height DESC LIMIT ?').all(addr, limit).map((r) => r.height as number);
  }

  /** Activité réelle par tranche de `step` ms depuis `since` : virements (hors récompenses), volume en unités, comptes actifs. */
  activity(since: number, step: number): Map<number, { transfers: number; volume: string; active: number }> {
    const b = '(timestamp / CAST(? AS INTEGER)) * CAST(? AS INTEGER)'; // division entière (les nombres JS arrivent en flottants)
    const tx = this.db.prepare(`SELECT ${b} AS b, COUNT(*) AS n, SUM(CAST(json_extract(data, '$.amount') AS INTEGER)) AS vol
      FROM txs WHERE from_addr != 'COINBASE' AND timestamp >= ? GROUP BY b`).all(step, step, since);
    const act = this.db.prepare(`SELECT b, COUNT(DISTINCT a) AS n FROM (
        SELECT ${b} AS b, from_addr AS a FROM txs WHERE from_addr != 'COINBASE' AND timestamp >= ?
        UNION ALL SELECT ${b} AS b, to_addr AS a FROM txs WHERE timestamp >= ?) GROUP BY b`).all(step, step, since, step, step, since);
    const out = new Map<number, { transfers: number; volume: string; active: number }>();
    for (const r of tx) out.set(Number(r.b), { transfers: Number(r.n), volume: String(r.vol ?? 0), active: 0 });
    for (const r of act) { const k = Number(r.b); out.set(k, { ...(out.get(k) ?? { transfers: 0, volume: '0' }), active: Number(r.n) }); }
    return out;
  }

  /** Transactions confirmées reçues par une adresse, de la plus ancienne à la plus récente (annuaire des pseudos). */
  txsTo(addr: string): TxRow[] {
    return this.rows('SELECT * FROM txs WHERE to_addr = ? ORDER BY block_height, idx', addr);
  }

  /** Historique d'un NFT (création puis transferts), du plus ancien au plus récent. */
  nftHistory(id: string): TxRow[] {
    return this.rows("SELECT * FROM txs WHERE json_extract(data, '$.nft.id') = ? ORDER BY block_height, idx", id);
  }

  // --- Données hors chaîne (boutique : articles, images, commandes) ---
  /** Appelé à chaque écriture (copie vers la base permanente). */
  kvListener?: (key: string, value: string) => void;
  kvGet(key: string): string | undefined {
    return this.db.prepare('SELECT value FROM kv WHERE key = ?').get(key)?.value as string | undefined;
  }
  kvSet(key: string, value: string, notify = true) {
    this.db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
    if (notify) this.kvListener?.(key, value);
  }
  /** Clés commençant par `prefix` (préfixes internes uniquement, jamais fournis par l'utilisateur). */
  kvList(prefix: string): { key: string; value: string }[] {
    return this.db.prepare('SELECT key, value FROM kv WHERE substr(key, 1, ?) = ? ORDER BY key').all(prefix.length, prefix) as { key: string; value: string }[];
  }

  close() { this.db.close(); }
}
