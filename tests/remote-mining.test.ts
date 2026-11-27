import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { blockHash, meetsTarget } from '@nova/shared';
import { createApp } from '../backend/src/api/server';
import { newNode, wallet } from './helpers';

describe('Minage à distance (programme téléchargeable)', () => {
  it('travail → nonce → bloc accepté et récompensé ; triche et rejeu refusés ; suivi du mineur', async () => {
    const node = newNode(), { app } = createApp(node), me = wallet();
    await request(app).get('/api/mining/work?address=nope').expect(400);
    const w = (await request(app).get(`/api/mining/work?address=${me.address}&hashrate=1234&threads=2`).expect(200)).body;
    expect(w.header).toMatchObject({ height: 1, miner: me.address });
    let nonce = 0;
    while (!meetsTarget(blockHash({ ...w.header, nonce }), w.header.difficulty)) nonce++;
    // un nonce faux est refusé par la validation normale de la chaîne
    let bad = nonce + 1; while (meetsTarget(blockHash({ ...w.header, nonce: bad }), w.header.difficulty)) bad++;
    await request(app).post('/api/mining/submit').send({ id: w.id, nonce: bad }).expect(409);
    expect((await request(app).post('/api/mining/submit').send({ id: w.id, nonce }).expect(201)).body.height).toBe(1);
    await request(app).post('/api/mining/submit').send({ id: w.id, nonce }).expect(410); // pas de rejeu
    expect(node.chain.state.balance(me.address)).toBe(BigInt(node.cfg.initialReward) * 10n ** 8n);
    const s = (await request(app).get(`/api/mining/address/${me.address}`).expect(200)).body;
    expect(s).toMatchObject({ totalBlocks: 1, blocks24h: 1, live: { hashrate: 1234, threads: 2 } });
  });
});
