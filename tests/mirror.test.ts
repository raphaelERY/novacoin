import { describe, expect, it } from 'vitest';
import { CONFIG } from '@nova/shared';
import { PgMirror } from '../backend/src/db/mirror';
import { Blockchain } from '../backend/src/core/blockchain';
import { Store } from '../backend/src/db/store';
import { TEST_CONFIG, mineOn, wallet } from './helpers';

// Nécessite un PostgreSQL de test : TEST_DATABASE_URL=postgresql://… npm test
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('base permanente PostgreSQL (Render + Neon)', () => {
  it('sauvegarde chaque bloc, survit à l’effacement du disque, suit les réorganisations', async () => {
    const cfg = { ...CONFIG, ...TEST_CONFIG };
    const m = new PgMirror(url!);
    await m.init();
    // base vierge pour le test
    await (m as unknown as { pool: { query: (q: string) => Promise<unknown> } }).pool.query('TRUNCATE nova_blocks');
    const a = new Blockchain(cfg, new Store(':memory:'));
    m.save(a.chain);
    a.on('block', (b) => m.save([b]));
    a.on('reorg', ({ fork }) => m.save(a.chain.slice(fork)));
    const miner = wallet();
    for (let i = 0; i < 3; i++) mineOn(a, miner.address);
    await m.flush();

    // « réveil » sur un disque vide : restauration depuis Postgres puis revalidation complète
    const restored = await m.load();
    const store = new Store(':memory:');
    store.writeBlocks(restored);
    const b = new Blockchain(cfg, store);
    expect(b.height).toBe(3);
    expect(b.tip.hash).toBe(a.tip.hash);
    expect(b.state.balance(miner.address)).toBe(a.state.balance(miner.address));

    // réorganisation vers une chaîne plus longue : Postgres suit
    const other = new Blockchain(cfg, new Store(':memory:'));
    for (let i = 0; i < 5; i++) mineOn(other, wallet().address);
    a.replaceChain(other.chain);
    await m.flush();
    expect((await m.load()).map((x) => x.hash)).toEqual(other.chain.map((x) => x.hash));
    await m.close();
  });
});
