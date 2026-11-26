import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../backend/src/api/server';
import { mineOn, newNode, tx, wallet } from './helpers';

describe('API REST', () => {
  const node = newNode();
  const { app } = createApp(node);
  const alice = wallet(), bob = wallet();
  mineOn(node.chain, alice.address);

  it('info, stats, blocs, recherche', async () => {
    const info = await request(app).get('/api/info').expect(200);
    expect(info.body).toMatchObject({ symbol: 'NVC', decimals: 8, height: 1 });
    expect((await request(app).get('/api/stats').expect(200)).body.series).toHaveLength(1);
    const blocks = await request(app).get('/api/blocks?limit=5').expect(200);
    expect(blocks.body.blocks[0].height).toBe(1);
    await request(app).get('/api/blocks/1').expect(200);
    await request(app).get('/api/blocks/999').expect(404);
    expect((await request(app).get(`/api/search/${alice.address}`)).body.type).toBe('address');
    expect((await request(app).get('/api/chain/validate')).body.valid).toBe(true);
  });

  it('transactions signées : acceptées, refusées, solde et historique', async () => {
    const t = tx(alice, bob.address, 1000n, 0);
    await request(app).post('/api/transactions').send(t).expect(201);
    expect((await request(app).post('/api/transactions').send(t).expect(400)).body.error).toMatch(/déjà/);
    await request(app).post('/api/transactions').send({ ...t, amount: '999', hash: t.hash }).expect(400);
    await request(app).post('/api/transactions').set('content-type', 'application/json').send('{oops').expect(400);
    expect((await request(app).get(`/api/transactions/${t.hash}`)).body.status).toBe('pending');
    const a = await request(app).get(`/api/address/${alice.address}`).expect(200);
    expect(a.body).toMatchObject({ nextNonce: 1, pendingOut: '2000' });
    await request(app).get('/api/address/nope').expect(400);
    mineOn(node.chain, alice.address, node.mempool.select(node.chain.state));
    node.mempool.revalidate(node.chain.state);
    const b = await request(app).get(`/api/address/${bob.address}`).expect(200);
    expect(b.body.balance).toBe('1000');
    expect(b.body.transactions[0].status).toBe('confirmed');
  });

  it('minage : validation des paramètres, start/stop', async () => {
    await request(app).post('/api/mining/start').send({ address: 'x' }).expect(400);
    await request(app).post('/api/mining/start').send({ address: alice.address, threads: 1 }).expect(200);
    expect((await request(app).get('/api/mining')).body.running).toBe(true);
    expect((await request(app).post('/api/mining/stop')).body.running).toBe(false);
    await request(app).post('/api/network/peers').send({ url: 'http://x' }).expect(400);
    await request(app).get('/api/nope').expect(404);
  });

  it('adresse unique : les pages sont relayées vers le site, /api reste l’API', async () => {
    const { createServer } = await import('node:http');
    const site = createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(`<p>page ${req.url} host=${req.headers.host}</p>`); });
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
    const n = newNode();
    const { app: one } = createApp(n, { frontendUrl: `http://127.0.0.1:${(site.address() as { port: number }).port}` });
    const page = await request(one).get('/banque?x=1').set('Host', 'nova.example').expect(200);
    expect(page.text).toBe('<p>page /banque?x=1 host=nova.example</p>');
    expect(page.headers['content-security-policy']).toBeUndefined(); // la CSP des pages vient du site, pas de l'API
    expect((await request(one).get('/api/info').expect(200)).body.symbol).toBe('NVC');
    await request(one).get('/api/inexistant').expect(404);
    site.close(); n.close();
  });

  it('statistiques réelles (par jour et par heure), sans prix inventé', async () => {
    const n = newNode(), a = wallet(), b = wallet();
    mineOn(n.chain, a.address);
    mineOn(n.chain, a.address, [tx(a, b.address, 700n, 0), tx(a, b.address, 300n, 1)]);
    const { app: s } = createApp(n);
    const d = (await request(s).get('/api/stats/activity?range=7d').expect(200)).body;
    expect(d.price).toBeNull();
    expect(d.series).toHaveLength(7);
    expect(d.series[6]).toMatchObject({ transfers: 2, volume: '1000', active: 2, blocks: 2, supply: (100n * 100_000_000n).toString() });
    expect(d.series[6].hashrate).toBeGreaterThan(0);
    expect(d.series[0]).toMatchObject({ transfers: 0, volume: '0', blocks: 0 });
    const hr = (await request(s).get('/api/stats/activity?range=24h').expect(200)).body;
    expect(hr.series).toHaveLength(24);
    expect(hr.series[23]).toMatchObject({ transfers: 2, blocks: 2 });
    expect((await request(s).get('/api/stats/activity?range=bidon').expect(200)).body.series).toHaveLength(30);
    n.close();
  });
});
