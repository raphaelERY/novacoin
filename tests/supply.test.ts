import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { NAMES_ADDRESS, signTransaction } from '@nova/shared';
import { createApp } from '../backend/src/api/server';
import { mineOn, newNode, wallet } from './helpers';

describe('Offre (adresses standard) et rich list', () => {
  it('total, circulation (brûlés exclus) en texte brut, classement des détenteurs', async () => {
    const node = newNode(), { app } = createApp(node), a = wallet(), b = wallet();
    mineOn(node.chain, a.address); mineOn(node.chain, a.address); mineOn(node.chain, b.address);
    const burn = signTransaction({ from: a.address, to: NAMES_ADDRESS, amount: '1', fee: '1000', nonce: 0, timestamp: Date.now(), memo: '@alice' }, a.privateKey);
    mineOn(node.chain, b.address, [burn]);
    const total = await request(app).get('/api/supply/total').expect(200);
    expect(total.type).toBe('text/plain');
    expect(total.text).toBe(String(node.cfg.maxSupply));
    const minted = node.chain.supply();
    const circ = (await request(app).get('/api/supply/circulating').expect(200)).text;
    expect(circ).toBe(((Number(minted) - 1) / 1e8).toString()); // 1 unité brûlée, aucun premine en test
    const js = (await request(app).get('/api/supply').expect(200)).body;
    expect(js).toMatchObject({ burned: '0.00000001', circulating: circ });
    const rl = (await request(app).get('/api/richlist?limit=2').expect(200)).body;
    expect(rl.top).toHaveLength(2);
    expect(BigInt(rl.top[0].balance) >= BigInt(rl.top[1].balance)).toBe(true);
    expect(rl.holders).toBe(3); // a, b, adresse de brûlage
  });
});
