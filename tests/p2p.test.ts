import { afterAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { createApp } from '../backend/src/api/server';
import { mineOn, newNode, tx, waitFor, wallet } from './helpers';

async function start(peers: string[] = []) {
  const node = newNode(peers);
  const { server } = createApp(node);
  await new Promise<void>((r) => server.listen(0, r));
  const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/p2p`;
  return { node, server, url };
}

describe('réseau P2P', () => {
  const all: Awaited<ReturnType<typeof start>>[] = [];
  afterAll(() => all.forEach(({ node, server }) => { node.close(); server.close(); }));

  it('synchronise, diffuse tx et blocs, résout les forks', async () => {
    const a = await start(); all.push(a);
    const m = wallet(), bob = wallet();
    for (let i = 0; i < 3; i++) mineOn(a.node.chain, m.address);

    const b = await start([a.url]); all.push(b);
    await waitFor(() => b.node.chain.height === 3); // synchro initiale
    expect(b.node.chain.tip.hash).toBe(a.node.chain.tip.hash);

    // tx soumise à B -> relayée à A
    const t = tx(m, bob.address, 500n, 0);
    b.node.submitTx(t);
    await waitFor(() => a.node.mempool.txs.has(t.hash));

    // bloc miné par A (worker threads) -> relayé à B, tx confirmée des deux côtés
    a.node.miner.start(m.address, 1);
    await waitFor(() => b.node.chain.height >= 4 && b.node.chain.state.balance(bob.address) === 500n);
    a.node.miner.stop();
    await waitFor(() => b.node.chain.tip.hash === a.node.chain.tip.hash);
    expect(b.node.mempool.txs.size).toBe(0);

    // fork : C (isolé) mine une branche plus longue puis se connecte -> A et B se réorganisent
    const c = await start(); all.push(c);
    for (let i = 0; i < a.node.chain.height + 3; i++) mineOn(c.node.chain, wallet().address);
    c.node.p2p.connect(a.url);
    await waitFor(() => a.node.chain.tip.hash === c.node.chain.tip.hash && b.node.chain.tip.hash === c.node.chain.tip.hash);
    // la tx orpheline revient en mempool (encore valide ? m n'a plus de fonds sur la branche de C -> retirée)
    expect(a.node.chain.state.balance(bob.address)).toBe(0n);
  });
});
