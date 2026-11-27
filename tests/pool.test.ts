import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { blockHash, meetsTarget } from '@nova/shared';
import { createApp } from '../backend/src/api/server';
import { newNode, wallet } from './helpers';

describe('Pool de minage', () => {
  it('parts vérifiées, triche refusée, bloc trouvé, récompense répartie aux mineurs', async () => {
    const node = newNode(), pool = wallet(), { app } = createApp(node, { poolKey: pool.privateKey }), a = wallet(), b = wallet();
    const get = async (w: ReturnType<typeof wallet>) => (await request(app).get(`/api/pool/work?address=${w.address}`).expect(200)).body;
    const solve = (h: Record<string, unknown>, diff: number, from = 0) => { let n = from; while (!meetsTarget(blockHash({ ...h, nonce: n } as never), diff)) n++; return n; };
    // fausse part
    const w0 = await get(a); let bad = 0; while (meetsTarget(blockHash({ ...w0.header, nonce: bad }), w0.shareDifficulty)) bad++;
    await request(app).post('/api/pool/submit').send({ id: w0.id, nonce: bad }).expect(400);
    const n0 = solve(w0.header, w0.shareDifficulty);
    let block: number | null = (await request(app).post('/api/pool/submit').send({ id: w0.id, nonce: n0 }).expect(200)).body.block;
    await request(app).post('/api/pool/submit').send({ id: w0.id, nonce: n0 }).expect(block === null ? 400 : 410); // pas de double comptage
    // a et b envoient des parts jusqu'à ce que l'une soit un bloc
    for (let i = 0; block === null && i < 2000; i++) {
      const who = i % 3 === 0 ? b : a, w = await get(who);
      const r = await request(app).post('/api/pool/submit').send({ id: w.id, nonce: solve(w.header, w.shareDifficulty, Math.floor(Math.random() * 1e9)) }).expect(200);
      block = r.body.block;
    }
    expect(block).toBe(1);
    const pays = [...node.mempool.txs.values()].filter((t) => t.from === pool.address);
    expect(pays.every((t) => t.to === a.address || t.to === b.address) && pays.some((t) => t.to === a.address)).toBe(true);
    const reward = BigInt(node.cfg.initialReward) * 10n ** 8n;
    const sum = pays.reduce((s, t) => s + BigInt(t.amount) + BigInt(t.fee), 0n);
    expect(sum <= (reward * 99n) / 100n && sum > (reward * 98n) / 100n).toBe(true); // 1 % de frais de pool
    const st = (await request(app).get('/api/pool/stats').expect(200)).body;
    expect(st.feePercent).toBe(1); expect(st.miners).toBeGreaterThanOrEqual(1); expect(st.blocks[0].height).toBe(1);
  });
});
