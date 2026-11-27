import { randomUUID } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { blockHash, isValidAddress, keyPairFromPrivateKey, meetsTarget, signTransaction, type Block } from '@nova/shared';
import type { NovaNode } from '../node';

const FEE_BPS = 100n; // 1 % gardé par le pool
const WINDOW = 600_000; // puissance estimée sur 10 min
const KV_ROUND = 'pool:round';

/**
 * Pool de minage (paiement proportionnel) : les mineurs cherchent des « parts », des solutions 16 fois plus faciles qu'un bloc.
 * Chaque part prouve un travail réel. Quand une part est aussi un bloc valide, la récompense (moins 1 %) est répartie
 * entre les mineurs selon leurs parts de la manche, par de vraies transactions signées par le pool.
 */
export function createPool(node: NovaNode, privateKey: string, limiter: (n: number) => RequestHandler) {
  const pool = keyPairFromPrivateKey(privateKey);
  const work = new Map<string, { tpl: Block; address: string; shareDiff: number; seen: Set<number> }>();
  const recent = new Map<string, { at: number; diff: number }[]>(); // parts récentes par mineur
  // shortcut: la manche en cours est sauvegardée toutes les 30 s ; un arrêt brutal peut perdre les dernières parts
  let round = new Map<string, number>(Object.entries(JSON.parse(node.store.kvGet(KV_ROUND) ?? '{}') as Record<string, number>));
  const found: { height: number; hash: string; at: number; reward: string; miners: number }[] = [];
  const save = () => node.store.kvSet(KV_ROUND, JSON.stringify(Object.fromEntries(round)));
  setInterval(save, 30_000).unref();

  const shareDifficulty = () => Math.max(node.cfg.minDifficulty, Math.floor(node.chain.nextDifficulty() / 16));
  const hashrate = (a: string) => {
    const now = Date.now(), list = (recent.get(a) ?? []).filter((s) => now - s.at < WINDOW);
    recent.set(a, list);
    return Math.round(list.reduce((s, x) => s + x.diff, 0) / (WINDOW / 1000));
  };

  /** Répartit la récompense d'un bloc trouvé entre les mineurs de la manche. */
  function payout(reward: bigint) {
    const total = [...round.values()].reduce((s, v) => s + v, 0);
    if (!total) return;
    const share = (reward * (10_000n - FEE_BPS)) / 10_000n, fee = BigInt(node.cfg.minFee);
    let nonce = node.mempool.nextNonce(pool.address, node.chain.state);
    for (const [to, w] of round) {
      const amount = (share * BigInt(Math.round(w))) / BigInt(Math.round(total)) - fee; // les frais réseau sont pris sur la part
      if (amount <= 0n || to === pool.address) continue;
      try { node.submitTx(signTransaction({ from: pool.address, to, amount: amount.toString(), fee: fee.toString(), nonce, timestamp: Date.now(), memo: 'Paiement du pool NovaCoin' }, pool.privateKey)); nonce++; }
      catch (e) { console.error('[pool] paiement refusé :', (e as Error).message); }
    }
    round = new Map(); save();
  }

  const r = Router();
  r.get('/work', limiter(120), (req, res) => {
    const address = String(req.query.address ?? '');
    if (!isValidAddress(address)) return void res.status(400).json({ error: 'Adresse de paiement invalide' });
    const tpl = node.template(pool.address), id = randomUUID(), shareDiff = shareDifficulty();
    work.set(id, { tpl, address, shareDiff, seen: new Set() });
    if (work.size > 2000) work.delete(work.keys().next().value!);
    const { transactions, ...header } = tpl;
    res.json({ id, header, shareDifficulty: shareDiff, txCount: transactions.length });
  });
  r.post('/submit', limiter(120), (req, res) => {
    const { id, nonce } = req.body ?? {};
    const w = typeof id === 'string' ? work.get(id) : undefined;
    if (!w) return void res.status(410).json({ error: 'Travail expiré : demandez-en un nouveau' });
    if (!Number.isSafeInteger(nonce) || nonce < 0 || w.seen.has(nonce)) return void res.status(400).json({ error: 'Part invalide ou déjà envoyée' });
    const hash = blockHash({ ...w.tpl, nonce });
    if (!meetsTarget(hash, w.shareDiff)) return void res.status(400).json({ error: 'Part invalide : le calcul ne correspond pas' });
    w.seen.add(nonce);
    round.set(w.address, (round.get(w.address) ?? 0) + w.shareDiff);
    recent.set(w.address, [...(recent.get(w.address) ?? []), { at: Date.now(), diff: w.shareDiff }]);
    let block: number | null = null;
    if (w.tpl.previousHash === node.chain.tip.hash && meetsTarget(hash, w.tpl.difficulty)) {
      try {
        node.submitBlock({ ...w.tpl, nonce, hash }, 'miner');
        const reward = BigInt(w.tpl.transactions[0].amount);
        found.unshift({ height: w.tpl.height, hash, at: Date.now(), reward: reward.toString(), miners: round.size });
        found.splice(20);
        block = w.tpl.height; work.clear();
        payout(reward);
      } catch (e) { console.error('[pool] bloc refusé :', (e as Error).message); }
    }
    res.json({ accepted: true, block });
  });
  r.get('/stats', (_req, res) => {
    const active = [...recent.keys()].filter((a) => (hashrate(a), recent.get(a)!.length > 0)); // une part dans les 10 dernières minutes
    res.json({
      address: pool.address, feePercent: Number(FEE_BPS) / 100, shareDifficulty: shareDifficulty(), networkDifficulty: node.chain.nextDifficulty(),
      miners: active.length, hashrate: active.reduce((s, a) => s + hashrate(a), 0), roundMiners: round.size, blocks: found,
    });
  });
  r.get('/miner/:address', (req, res) => {
    const a = req.params.address;
    if (!isValidAddress(a)) return void res.status(400).json({ error: 'Adresse invalide' });
    const total = [...round.values()].reduce((s, v) => s + v, 0);
    const paid = node.store.txsByAddress(a, 200, 0).filter((t) => t.from === pool.address);
    res.json({
      hashrate: hashrate(a), roundPercent: total ? Math.round(((round.get(a) ?? 0) / total) * 1000) / 10 : 0,
      paid: paid.reduce((s, t) => s + BigInt(t.amount), 0n).toString(), payments: paid.slice(0, 10).map((t) => ({ hash: t.hash, amount: t.amount, timestamp: t.timestamp })),
    });
  });
  return r;
}
