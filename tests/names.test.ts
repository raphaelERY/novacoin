import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { NAMES_ADDRESS, buildDirectory, isValidAddress, signTransaction } from '@nova/shared';
import { createApp } from '../backend/src/api/server';
import { mineOn, newNode, wallet } from './helpers';

type W = ReturnType<typeof wallet>;
const claim = (w: W, memo: string, nonce: number) =>
  signTransaction({ from: w.address, to: NAMES_ADDRESS, amount: '1', fee: '1000', nonce, timestamp: Date.now(), memo }, w.privateKey);

describe('Pseudos @nom', () => {
  it('registre : adresse valide, premier arrivé premier servi, un pseudo par compte, format strict', () => {
    expect(isValidAddress(NAMES_ADDRESS)).toBe(true);
    const d = buildDirectory([
      { from: 'a', to: NAMES_ADDRESS, memo: '@lea' },
      { from: 'b', to: NAMES_ADDRESS, memo: '@lea' }, // déjà pris
      { from: 'a', to: NAMES_ADDRESS, memo: '@autre' }, // a déjà un pseudo
      { from: 'b', to: NAMES_ADDRESS, memo: '@Bad!' }, // format invalide
      { from: 'c', to: 'ailleurs', memo: '@hugo' }, // pas envoyé au registre
      { from: 'b', to: NAMES_ADDRESS, memo: '@bob_1' },
    ]);
    expect([...d.byName]).toEqual([['lea', 'a'], ['bob_1', 'b']]);
    expect(d.byAddr.get('c')).toBeUndefined();
  });

  it('API : réservation confirmée, résolution, recherche, adresse', async () => {
    const node = newNode(), { app } = createApp(node), lea = wallet(), rival = wallet();
    mineOn(node.chain, lea.address); mineOn(node.chain, rival.address);
    await request(app).get('/api/names/lea').expect(404);
    await request(app).get('/api/names/x!').expect(400);
    mineOn(node.chain, lea.address, [claim(lea, '@lea', 0)]);
    mineOn(node.chain, lea.address, [claim(rival, '@lea', 0)]);
    expect((await request(app).get('/api/names/@Lea').expect(200)).body).toEqual({ name: 'lea', address: lea.address });
    expect((await request(app).get('/api/search/@lea')).body).toEqual({ type: 'address', id: lea.address });
    expect((await request(app).get(`/api/address/${lea.address}`)).body.name).toBe('lea');
    expect((await request(app).get(`/api/address/${rival.address}`)).body.name).toBeNull();
  });
});
