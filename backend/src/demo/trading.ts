import { randomBytes } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { compileScript, isValidAddress, runScript, verifyDemo, type Bar, type BotState, type DemoRequest } from '@nova/shared';
import type { NovaNode } from '../node';

/*
 * Simulateur de trading DÉMO : un marché fictif « NVC-DÉMO » et de l'argent fictif.
 * Aucun lien avec la valeur du NVC réel (qui n'a pas de cours). Les prix sont calculés depuis une graine secrète
 * du serveur : ils sont les mêmes pour tous, ne se rejouent pas, et personne ne peut lire les prix futurs.
 */
const START_CASH = 10_000;
const MIN = 60_000;
interface Order { id: string; side: 'buy' | 'sell'; price: number; qty: number; at: number }
interface Fill { at: number; side: 'buy' | 'sell'; qty: number; price: number; reason: string }
interface Bot { src: string; on: boolean; logs: string[]; state: BotState }
interface Acct { cash: number; qty: number; avg: number; sl: number | null; tp: number | null; orders: Order[]; history: Fill[]; bot: Bot | null; created: number }
const newAcct = (): Acct => ({ cash: START_CASH, qty: 0, avg: 0, sl: null, tp: null, orders: [], history: [], bot: null, created: Date.now() });
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

export function createDemo(node: NovaNode, limiter: (n: number) => RequestHandler, names: (a: string) => string | null) {
  // --- le marché ---
  let seedHex = node.store.kvGet('demo:seed');
  if (!seedHex) { seedHex = randomBytes(4).toString('hex'); node.store.kvSet('demo:seed', seedHex); }
  const seed = parseInt(seedHex, 16) | 0;
  const h = (n: number, salt: number) => { let x = Math.imul((n | 0) ^ seed, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b); x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); x ^= x >>> 12; x = Math.imul(x, 0x297a2d39); x ^= x >>> 15; return (x >>> 0) / 4294967296; };
  const noise = (x: number, period: number, amp: number, salt: number) => {
    const i = Math.floor(x / period), f = x / period - i, s = f * f * (3 - 2 * f);
    return ((h(i, salt) * (1 - s) + h(i + 1, salt) * s) * 2 - 1) * amp;
  };
  // bougies vivantes (~0,25 % par minute) mais sans emballement : ~3 % d'amplitude sur 3 h, prix entre ~2,1 et ~2,8 sur un mois
  const boundary = (m: number) => 2.5 * Math.exp(noise(m, 4320, 0.1, 1) + noise(m, 720, 0.035, 2) + noise(m, 90, 0.018, 3) + noise(m, 12, 0.01, 4) + (h(m, 5) - 0.5) * 0.007);
  const candle = (m: number): Bar => {
    const o = boundary(m), c = boundary(m + 1);
    return { t: m * MIN, o, c, h: Math.max(o, c) * (1 + h(m, 6) * 0.0035), l: Math.min(o, c) * (1 - h(m, 7) * 0.0035), v: Math.round(400 + h(m, 8) * 3600 * (1 + Math.abs(c - o) / o * 150)) };
  };
  const priceAt = (ms: number) => {
    const m = Math.floor(ms / MIN), k = candle(m), s = (ms % MIN) / MIN;
    const p = k.o + (k.c - k.o) * s + (h(Math.floor(ms / 1000), 9) - 0.5) * k.o * 0.0015;
    return Math.min(k.h, Math.max(k.l, p));
  };
  /** Bougie en cours : seulement le chemin déjà parcouru, jamais la clôture future. */
  const partial = (now: number): Bar => {
    const m = Math.floor(now / MIN), k = candle(m), path = [];
    for (let t = m * MIN; t <= now; t += 1000) path.push(priceAt(t));
    const c = priceAt(now);
    return { t: m * MIN, o: k.o, c, h: Math.max(...path, c), l: Math.min(...path, c), v: Math.round(k.v * ((now % MIN) / MIN)) };
  };
  const bars = (tf: number, limit: number, now = Date.now()) => {
    const cur = Math.floor(now / MIN), first = (Math.floor(cur / tf) - limit + 1) * tf, out: Bar[] = [];
    for (let g = first; g <= cur; g += tf) {
      const ks = [];
      for (let m = g; m < g + tf && m <= cur; m++) ks.push(m === cur ? partial(now) : candle(m));
      out.push({ t: g * MIN, o: ks[0].o, c: ks.at(-1)!.c, h: Math.max(...ks.map((k) => k.h)), l: Math.min(...ks.map((k) => k.l)), v: ks.reduce((s, k) => s + k.v, 0) });
    }
    return out;
  };

  // --- les comptes démo ---
  const accts = new Map<string, Acct>(node.store.kvList('demo:acct:').map(({ key, value }) => [key.slice(10), JSON.parse(value) as Acct]));
  const save = (a: string) => node.store.kvSet(`demo:acct:${a}`, JSON.stringify(accts.get(a)));
  const get = (a: string) => { let x = accts.get(a); if (!x) { x = newAcct(); accts.set(a, x); } return x; };
  const fill = (x: Acct, side: 'buy' | 'sell', qty: number, price: number, reason: string) => {
    qty = r4(qty);
    if (!(qty > 0)) throw new Error('Quantité invalide');
    if (side === 'buy') {
      if (qty * price > x.cash + 1e-9) throw new Error('Solde démo insuffisant');
      x.avg = (x.avg * x.qty + price * qty) / (x.qty + qty); x.qty = r4(x.qty + qty); x.cash -= qty * price;
    } else {
      if (qty > x.qty + 1e-9) throw new Error('Position insuffisante');
      x.qty = r4(x.qty - qty); x.cash += qty * price;
      if (x.qty <= 0) { x.qty = 0; x.avg = 0; x.sl = null; x.tp = null; }
    }
    x.history.unshift({ at: Date.now(), side, qty, price, reason });
    x.history.splice(100);
  };
  const view = (a: string) => {
    const x = accts.get(a) ?? newAcct(), p = priceAt(Date.now()), equity = x.cash + x.qty * p;
    return { ...x, bot: x.bot && { src: x.bot.src, on: x.bot.on, logs: x.bot.logs }, price: p, equity, pnl: equity - START_CASH, pnlPct: (equity / START_CASH - 1) * 100, startCash: START_CASH, name: names(a) };
  };

  // Chaque seconde : ordres à cours limité, stop loss, take profit. Chaque minute close : les robots.
  let lastMinute = Math.floor(Date.now() / MIN);
  const tick = () => {
    const now = Date.now(), p = priceAt(now);
    for (const [a, x] of accts) {
      let changed = false;
      for (const o of [...x.orders]) {
        if ((o.side === 'buy' && p <= o.price) || (o.side === 'sell' && p >= o.price)) {
          x.orders = x.orders.filter((y) => y !== o); changed = true;
          try { fill(x, o.side, Math.min(o.qty, o.side === 'sell' ? x.qty : o.qty), o.price, 'ordre limite'); } catch { /* fonds ou position insuffisants au déclenchement : ordre annulé */ }
        }
      }
      if (x.qty > 0 && x.sl !== null && p <= x.sl) { fill(x, 'sell', x.qty, p, 'stop loss'); changed = true; }
      else if (x.qty > 0 && x.tp !== null && p >= x.tp) { fill(x, 'sell', x.qty, p, 'take profit'); changed = true; }
      if (changed) save(a);
    }
    const m = Math.floor(now / MIN);
    if (m === lastMinute) return;
    lastMinute = m;
    const history = bars(1, 200, m * MIN - 1); // bougies closes uniquement
    for (const [a, x] of accts) {
      if (!x.bot?.on) continue;
      const log = (s: string) => { x.bot!.logs.unshift(`${new Date().toISOString().slice(11, 16)} ${s}`); x.bot!.logs.splice(50); };
      try {
        for (const act of runScript(compileScript(x.bot.src), { bars: history, position: x.qty, cash: x.cash }, x.bot.state)) {
          if (act.kind === 'log') { log(act.text); continue; }
          try {
            const qty = act.kind === 'sell_all' ? x.qty : act.kind === 'buy' ? Math.min(act.qty, (x.cash / p) * 0.9999) : act.qty;
            if (qty > 0) { fill(x, act.kind === 'buy' ? 'buy' : 'sell', qty, p, 'robot'); log(`${act.kind === 'buy' ? 'achat' : 'vente'} ${r4(qty)} à ${p.toFixed(4)}`); }
          } catch (e) { log(`ordre refusé : ${(e as Error).message}`); }
        }
      } catch (e) { x.bot.on = false; log(`arrêté : ${(e as Error).message}`); }
      save(a);
    }
  };
  setInterval(tick, 1000).unref();

  // --- API ---
  const seen = new Map<string, number>(); // signatures déjà utilisées (anti-rejeu, 2 min)
  const r = Router();
  r.get('/market', (req, res) => {
    const tf = [1, 5, 15, 60].includes(Number(req.query.tf)) ? Number(req.query.tf) : 1;
    const limit = Math.min(300, Math.max(10, Number(req.query.limit) || 150));
    res.json({ symbol: 'NVC-DÉMO', price: priceAt(Date.now()), tf, candles: bars(tf, limit), notice: 'Simulation : prix fictifs, sans lien avec le NVC réel.' });
  });
  r.get('/account/:address', (req, res) => {
    if (!isValidAddress(req.params.address)) return void res.status(400).json({ error: 'Adresse invalide' });
    res.json(view(req.params.address));
  });
  r.get('/leaderboard', (_req, res) => {
    const p = priceAt(Date.now());
    const rows = [...accts].map(([a, x]) => ({ address: a, name: names(a), equity: x.cash + x.qty * p, trades: x.history.length, bot: !!x.bot?.on }))
      .filter((r) => r.trades > 0).sort((a, b) => b.equity - a.equity).slice(0, 50)
      .map((r, i) => ({ rank: i + 1, ...r, pnlPct: (r.equity / START_CASH - 1) * 100 }));
    res.json({ startCash: START_CASH, rows });
  });
  r.post('/action', limiter(60), (req, res) => {
    const body = req.body as DemoRequest, a = verifyDemo(body);
    if (!a) return void res.status(401).json({ error: 'Signature invalide ou expirée' });
    const now = Date.now();
    for (const [s, t] of seen) if (now - t > 120_000) seen.delete(s);
    if (seen.has(body.signature)) return void res.status(409).json({ error: 'Requête déjà reçue' });
    seen.set(body.signature, now);
    const x = get(a), p = priceAt(now), q = (body.payload ?? {}) as Record<string, unknown>;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
    try {
      switch (body.action) {
        case 'order': {
          const side = q.side === 'sell' ? 'sell' : 'buy', qty = num(q.qty);
          if (!qty) throw new Error('Quantité invalide');
          if (q.type === 'limit') {
            const price = num(q.price); if (!price) throw new Error('Prix limite invalide');
            if (x.orders.length >= 20) throw new Error('20 ordres en attente maximum');
            x.orders.push({ id: randomBytes(6).toString('hex'), side, price, qty: r4(qty), at: now });
          } else fill(x, side, qty, p, 'manuel');
          if (side === 'buy') { const sl = num(q.sl), tp = num(q.tp); if (sl) x.sl = sl; if (tp) x.tp = tp; }
          break;
        }
        case 'cancel': x.orders = x.orders.filter((o) => o.id !== q.id); break;
        case 'protect': x.sl = num(q.sl); x.tp = num(q.tp); break;
        case 'bot': {
          const src = typeof q.src === 'string' ? q.src : '';
          compileScript(src); // refuse un script invalide avant de l'enregistrer
          const same = x.bot?.src === src;
          x.bot = { src, on: q.on === true, logs: x.bot?.logs ?? [], state: same && x.bot ? x.bot.state : { vars: {}, prev: {} } };
          x.bot.logs.unshift(`${new Date().toISOString().slice(11, 16)} robot ${x.bot.on ? 'démarré' : 'arrêté'}`); x.bot.logs.splice(50);
          break;
        }
        case 'reset': accts.set(a, newAcct()); break;
        default: throw new Error('Action inconnue');
      }
    } catch (e) { return void res.status(400).json({ error: (e as Error).message }); }
    save(a);
    res.json(view(a));
  });
  return r;
}
