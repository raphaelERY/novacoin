import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { signTransaction } from '@nova/shared';
import { createApp } from '../backend/src/api/server';
import { hashPassword } from '../backend/src/security/hash';
import { newTotpSecret } from '../backend/src/security/totp';
import { mine, newNode, wallet } from './helpers';
import type { NovaNode } from '../backend/src/node';

const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex').toString('base64');
const tick = () => new Promise((r) => setTimeout(r, 20));
async function mineNode(n: NovaNode, to: string) { n.submitBlock(mine(n.template(to)), 'miner'); await tick(); }
const UNIT = 100_000_000n;

async function setupShop(extra = {}) {
  const n = newNode(), shopW = wallet(), owner = wallet(), buyer = wallet();
  const { app } = createApp(n, { shop: { shopKey: shopW.privateKey, payTo: owner.address, ...extra } });
  await mineNode(n, shopW.address); // NVC pour les frais de la boutique
  await mineNode(n, buyer.address);
  const img = (await request(app).post('/api/shop/images').send({ data: PNG }).expect(201)).body.hash;
  const item = (await request(app).post('/api/shop/items').send({ name: 'Nova Lion', collection: 'Lions', image: img, priceEurCents: 99, priceNvc: String(UNIT), supply: 2 }).expect(201)).body;
  return { n, app, shopW, owner, buyer, item, img };
}

describe('boutique NFT', () => {
  it('achat en NVC : virement détecté dans un bloc, NFT créé sur l’adresse de l’acheteur', async () => {
    const { n, app, owner, buyer, item, shopW } = await setupShop();
    const shopInfo = (await request(app).get('/api/shop').expect(200)).body;
    expect(shopInfo.items[0]).toMatchObject({ name: 'Nova Lion', remaining: 2, priceEurCents: 99 });
    const o = (await request(app).post('/api/shop/orders').send({ itemId: item.id, buyer: buyer.address, method: 'nvc' }).expect(201)).body;
    expect(o).toMatchObject({ payTo: owner.address, amount: String(UNIT), memo: `NFT-${o.orderId}` });
    // paiement insuffisant ignoré, puis bon paiement
    n.submitTx(signTransaction({ from: buyer.address, to: owner.address, amount: '1', fee: '1000', nonce: 0, timestamp: Date.now(), memo: o.memo }, buyer.privateKey));
    n.submitTx(signTransaction({ from: buyer.address, to: owner.address, amount: String(UNIT), fee: '1000', nonce: 1, timestamp: Date.now(), memo: o.memo }, buyer.privateKey));
    await mineNode(n, shopW.address);
    expect((await request(app).get(`/api/shop/orders/${o.orderId}`)).body).toMatchObject({ status: 'sent', edition: 1 });
    await mineNode(n, shopW.address);
    const done = (await request(app).get(`/api/shop/orders/${o.orderId}`)).body;
    expect(done.status).toBe('delivered');
    const mine_ = (await request(app).get(`/api/nfts?owner=${buyer.address}`)).body;
    expect(mine_.nfts[0]).toMatchObject({ name: 'Nova Lion #1', edition: 1, supply: 2, owner: buyer.address });
    expect((await request(app).get(`/api/nfts/${mine_.nfts[0].id}`)).body.history).toHaveLength(1);
    expect(n.chain.state.balance(owner.address)).toBe(UNIT + 1n); // 1 NVC + le paiement insuffisant (ignoré pour la commande)
    n.close();
  });

  it('stock limité : réservations comptées, refus au-delà', async () => {
    const { n, app, item, buyer } = await setupShop();
    for (let i = 0; i < 2; i++) await request(app).post('/api/shop/orders').send({ itemId: item.id, buyer: buyer.address, method: 'nvc' }).expect(201);
    expect((await request(app).post('/api/shop/orders').send({ itemId: item.id, buyer: buyer.address, method: 'nvc' }).expect(400)).body.error).toMatch(/Épuisé/);
    n.close();
  });

  it('PayPal : livraison seulement si PayPal confirme le bon montant en euros pour cette commande', async () => {
    let amount = '0.99';
    const calls: string[] = [];
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method} ${url.replace(/^https:\/\/[^/]+/, '')}`);
      const body = init?.body && String(init.body).startsWith('{') ? JSON.parse(String(init.body)) : null;
      if (url.endsWith('/v1/oauth2/token')) return Response.json({ access_token: 'tok' });
      if (url.endsWith('/v2/checkout/orders')) { (fakeFetch as any).custom = body.purchase_units[0].custom_id; return Response.json({ id: 'PP123' }); }
      if (url.endsWith('/capture')) return Response.json({ status: 'COMPLETED', purchase_units: [{ payments: { captures: [{ id: 'CAP1', status: 'COMPLETED', custom_id: (fakeFetch as any).custom, amount: { currency_code: 'EUR', value: amount } }] } }] });
      return Response.json({}, { status: 404 });
    }) as typeof fetch;
    const { n, app, item, buyer, shopW } = await setupShop({ paypal: { clientId: 'cid', secret: 'sec', live: false }, fetch: fakeFetch });
    expect((await request(app).get('/api/shop')).body.paypal).toEqual({ clientId: 'cid', live: false }); // le secret n'est jamais exposé
    // montant trafiqué côté PayPal (0,01 €) : refusé
    amount = '0.01';
    const bad = (await request(app).post('/api/shop/orders').send({ itemId: item.id, buyer: buyer.address, method: 'paypal' }).expect(201)).body;
    await request(app).post(`/api/shop/orders/${bad.orderId}/capture`).expect(400);
    amount = '0.99';
    const o = (await request(app).post('/api/shop/orders').send({ itemId: item.id, buyer: buyer.address, method: 'paypal' }).expect(201)).body;
    expect(o.paypalOrderId).toBe('PP123');
    expect((await request(app).post(`/api/shop/orders/${o.orderId}/capture`).expect(200)).body.status).toBe('sent');
    await mineNode(n, shopW.address);
    expect(n.chain.state.nfts.size).toBe(1);
    expect(calls).toContain('POST /v2/checkout/orders/PP123/capture');
    const pub = (await request(app).get(`/api/shop/orders/${o.orderId}`)).body;
    expect(pub.paypalOrderId).toBeUndefined();
    n.close();
  });

  it('images : vrai format vérifié, taille limitée ; administration protégée', async () => {
    const { n, app, img } = await setupShop();
    const r = await request(app).get(`/api/shop/images/${img}`).expect(200);
    expect(r.headers['content-type']).toBe('image/png');
    await request(app).post('/api/shop/images').send({ data: Buffer.from('<script>alert(1)</script>').toString('base64') }).expect(400);
    await request(app).post('/api/shop/images').send({ data: Buffer.alloc(600 * 1024).toString('base64') }).expect(413);
    await request(app).get('/api/shop/images/../../etc').expect(404);
    n.close();
    const n2 = newNode();
    const { app: secured } = createApp(n2, { admin: { passwordHash: await hashPassword('x'.repeat(20), { m: 19456, t: 1, p: 1 }), totpSecret: newTotpSecret() }, shop: { shopKey: wallet().privateKey } });
    await request(secured).post('/api/shop/images').send({ data: PNG }).expect(401);
    await request(secured).post('/api/shop/items').send({}).expect(401);
    await request(secured).get('/api/shop/admin/orders').expect(401);
    n2.close();
  });
});
