'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Maximize2, Minimize2, Play, Square, TriangleAlert, Trophy } from 'lucide-react';
import { EXAMPLE_BOT, ScriptError, compileScript, signDemo } from '@nova/shared';
import { api, post } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { BButton, BCard, BError, bInput, bLabel } from '@/components/bank';

interface Bar { t: number; o: number; h: number; l: number; c: number; v: number }
interface Market { symbol: string; price: number; tf: number; candles: Bar[] }
interface Account {
  cash: number; qty: number; avg: number; sl: number | null; tp: number | null; equity: number; pnl: number; pnlPct: number; price: number; startCash: number;
  orders: { id: string; side: 'buy' | 'sell'; price: number; qty: number }[]; history: { at: number; side: 'buy' | 'sell'; qty: number; price: number; reason: string }[];
  bot: { src: string; on: boolean; logs: string[] } | null;
}
interface Board { rows: { rank: number; address: string; name: string | null; equity: number; pnlPct: number; trades: number; bot: boolean }[] }

const TF = [[1, '1m'], [5, '5m'], [15, '15m'], [60, '1h']] as const;
const eur = (v: number, d = 2) => `${v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d })} € démo`;
const px = (v: number) => v.toLocaleString('fr-FR', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const sma = (bars: Bar[], n: number) => bars.map((_, i) => (i + 1 < n ? null : bars.slice(i + 1 - n, i + 1).reduce((s, b) => s + b.c, 0) / n));

/** Graphique en bougies dessiné en SVG : bougies, moyennes mobiles, volume, dernier prix. */
function Chart({ bars, price, showMa, narrow }: { bars: Bar[]; price: number; showMa: boolean; narrow: boolean }) {
  const W = narrow ? 380 : 640, H = narrow ? 330 : 360, R = 58, top = 10, ch = 250, vt = 275, vh = 60;
  if (!bars.length) return <div className="h-64 animate-pulse rounded-2xl bg-white/[0.03]" />;
  const hi = Math.max(...bars.map((b) => b.h)), lo = Math.min(...bars.map((b) => b.l)), pad = (hi - lo) * 0.08 || 0.01;
  const y = (v: number) => top + ((hi + pad - v) / (hi - lo + 2 * pad)) * ch, step = (W - R) / bars.length, bw = Math.max(1, step * 0.65);
  const vmax = Math.max(...bars.map((b) => b.v)), x = (i: number) => i * step + step / 2;
  const line = (vals: (number | null)[]) => vals.map((v, i) => (v === null ? '' : `${vals[i - 1] == null ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join('');
  const ticks = Array.from({ length: 5 }, (_, i) => lo - pad + ((hi - lo + 2 * pad) * i) / 4);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Graphique en bougies NVC-DÉMO, dernier prix ${px(price)}`}>
      {ticks.map((v) => <g key={v}><line x1="0" x2={W - R} y1={y(v)} y2={y(v)} stroke="rgba(255,255,255,.05)" /><text x={W - R + 6} y={y(v) + 4} fontSize="10" fill="#737373">{v.toFixed(3)}</text></g>)}
      {bars.map((b, i) => {
        const up = b.c >= b.o, col = up ? '#34d399' : '#f87171';
        return (
          <g key={b.t}>
            <rect x={x(i) - bw / 2} y={vt + vh - (b.v / vmax) * vh} width={bw} height={(b.v / vmax) * vh} fill={col} opacity=".25" />
            <line x1={x(i)} x2={x(i)} y1={y(b.h)} y2={y(b.l)} stroke={col} strokeWidth="1" />
            <rect x={x(i) - bw / 2} y={y(Math.max(b.o, b.c))} width={bw} height={Math.max(1, Math.abs(y(b.o) - y(b.c)))} fill={col}>
              <title>{`${new Date(b.t).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · O ${px(b.o)} H ${px(b.h)} B ${px(b.l)} C ${px(b.c)} · vol ${b.v}`}</title>
            </rect>
          </g>
        );
      })}
      {showMa && <><path d={line(sma(bars, 20))} fill="none" stroke="#facc15" strokeWidth="1.2" /><path d={line(sma(bars, 50))} fill="none" stroke="#a78bfa" strokeWidth="1.2" /></>}
      <line x1="0" x2={W - R} y1={y(price)} y2={y(price)} stroke="#fff" strokeDasharray="3 3" strokeOpacity=".5" />
      <rect x={W - R + 2} y={y(price) - 9} width={R - 4} height="18" rx="4" fill="#fff" />
      <text x={W - R + 6} y={y(price) + 4} fontSize="10" fontWeight="700" fill="#000">{price.toFixed(4)}</text>
      {[0, Math.floor(bars.length / 2), bars.length - 1].map((i) => <text key={i} x={Math.min(x(i), W - R - 30)} y={H - 2} fontSize="10" fill="#737373">{new Date(bars[i].t).toLocaleString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</text>)}
    </svg>
  );
}

export default function Trading() {
  const kp = useWallet().unlocked!;
  const [tf, setTf] = useState(1);
  const [ma, setMa] = useState(true);
  const [market, setMarket] = useState<Market | null>(null);
  const [acct, setAcct] = useState<Account | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [tab, setTab] = useState<'pos' | 'ord' | 'hist' | 'bot' | 'top'>('pos');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [type, setType] = useState<'market' | 'limit'>('market');
  const [qty, setQty] = useState(''); const [limit, setLimit] = useState(''); const [sl, setSl] = useState(''); const [tp, setTp] = useState('');
  const [src, setSrc] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [full, setFull] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => setNarrow(innerWidth < 640), []);

  const load = useCallback(async () => {
    try {
      const [m, a] = await Promise.all([api<Market>(`/demo/market?tf=${tf}&limit=${narrow ? 60 : 120}`), api<Account>(`/demo/account/${kp.address}`)]);
      setMarket(m); setAcct(a);
    } catch { /* réseau : nouvel essai au prochain tour */ }
  }, [tf, kp.address, narrow]);
  useEffect(() => { void load(); const id = setInterval(load, 2000); return () => clearInterval(id); }, [load]);
  useEffect(() => { if (tab === 'top') void api<Board>('/demo/leaderboard').then(setBoard); }, [tab, acct?.equity]);
  useEffect(() => { if (acct && !src) setSrc(acct.bot?.src ?? EXAMPLE_BOT); }, [acct, src]);
  useEffect(() => { const on = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', on); return () => document.removeEventListener('fullscreenchange', on); }, []);

  const act = async (action: string, payload: unknown) => {
    setBusy(true); setErr('');
    try { setAcct(await post<Account>('/demo/action', signDemo(action, payload, kp.privateKey))); return true; }
    catch (e) { setErr((e as Error).message); return false; } finally { setBusy(false); }
  };
  const syntax = useMemo(() => { try { compileScript(src); return ''; } catch (e) { return e instanceof ScriptError ? e.message : String(e); } }, [src]);
  const price = market?.price ?? 0, first = market?.candles[0]?.o ?? price, chg = first ? (price / first - 1) * 100 : 0;
  const n = (s: string) => Number(s.replace(',', '.'));
  const maxQty = acct ? (side === 'buy' ? acct.cash / (type === 'limit' && n(limit) > 0 ? n(limit) : price || 1) : acct.qty) : 0;

  return (
    <div className="space-y-4">
      <div role="note" className="flex items-start gap-2 rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-xs text-amber-200">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />Simulation : prix fictifs et argent fictif (« € démo »). Aucun lien avec le NVC réel, qui n’a pas de cours. Rien n’est réellement acheté ni vendu.
      </div>

      <div ref={box} className={`space-y-3 ${full ? 'overflow-auto bg-[#0a0a0a] p-4' : ''}`}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-xs text-neutral-500">NVC-DÉMO / € démo</div>
            <div className="flex items-baseline gap-3"><span className="text-3xl font-light tabular-nums">{price ? px(price) : '…'}</span>
              <span className={`text-sm font-medium ${chg >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{chg >= 0 ? '+' : ''}{chg.toFixed(2).replace('.', ',')} %</span></div>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {TF.map(([v, l]) => <button key={v} onClick={() => setTf(v)} aria-pressed={tf === v} className={`rounded-full px-3 py-1 text-xs font-semibold ${tf === v ? 'bg-white text-black' : 'text-neutral-400 hover:text-white'}`}>{l}</button>)}
            <button onClick={() => setMa(!ma)} aria-pressed={ma} className={`rounded-full px-3 py-1 text-xs font-semibold ${ma ? 'text-amber-300' : 'text-neutral-500'}`}>MM 20/50</button>
            <button onClick={() => (full ? document.exitFullscreen() : box.current?.requestFullscreen())} aria-label={full ? 'Quitter le plein écran' : 'Plein écran'} className="rounded-full p-1.5 text-neutral-400 hover:text-white">
              {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</button>
          </div>
        </div>
        <BCard className="p-2"><Chart bars={market?.candles ?? []} price={price} showMa={ma} narrow={narrow} /></BCard>
      </div>

      <div className="grid gap-4 md:grid-cols-[1fr_1.3fr]">
        <BCard className="space-y-3">
          <div className="grid grid-cols-2 gap-1 rounded-full bg-white/[0.05] p-1">
            {(['buy', 'sell'] as const).map((s) => <button key={s} onClick={() => setSide(s)} className={`rounded-full py-2 text-sm font-semibold ${side === s ? (s === 'buy' ? 'bg-emerald-500 text-black' : 'bg-rose-500 text-black') : 'text-neutral-400'}`}>{s === 'buy' ? 'Acheter' : 'Vendre'}</button>)}
          </div>
          <div className="flex gap-2 text-xs">{(['market', 'limit'] as const).map((t) => <button key={t} onClick={() => setType(t)} className={`rounded-full px-3 py-1 ${type === t ? 'bg-white/15 text-white' : 'text-neutral-500'}`}>{t === 'market' ? 'Au marché' : 'Limite'}</button>)}</div>
          {type === 'limit' && <div><label htmlFor="lim" className={bLabel}>Prix limite</label><input id="lim" className={bInput} inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder={price ? px(price) : ''} /></div>}
          <div><label htmlFor="qty" className={bLabel}>Quantité (NVC-DÉMO)</label><input id="qty" className={bInput} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" />
            <div className="mt-2 flex gap-1">{[25, 50, 100].map((p) => <button key={p} onClick={() => setQty(String(Math.floor(maxQty * p) / 100))} className="flex-1 rounded-full bg-white/[0.05] py-1 text-xs text-neutral-300 hover:bg-white/10">{p} %</button>)}</div></div>
          {side === 'buy' && <div className="grid grid-cols-2 gap-2">
            <div><label htmlFor="sl" className={bLabel}>Stop loss</label><input id="sl" className={bInput} inputMode="decimal" value={sl} onChange={(e) => setSl(e.target.value)} placeholder="prix" /></div>
            <div><label htmlFor="tp" className={bLabel}>Take profit</label><input id="tp" className={bInput} inputMode="decimal" value={tp} onChange={(e) => setTp(e.target.value)} placeholder="prix" /></div></div>}
          {err && <BError>{err}</BError>}
          <BButton className={`w-full ${side === 'buy' ? '!bg-emerald-500' : '!bg-rose-500'}`} loading={busy} disabled={!(n(qty) > 0)}
            onClick={async () => { if (await act('order', { side, type, qty: n(qty), price: n(limit) || undefined, sl: n(sl) || undefined, tp: n(tp) || undefined })) { setQty(''); } }}>
            {side === 'buy' ? 'Acheter' : 'Vendre'} {n(qty) > 0 ? `${n(qty)} NVC-DÉMO` : ''}
          </BButton>
          {acct && <dl className="space-y-1 text-xs text-neutral-400">
            <div className="flex justify-between"><dt>Solde</dt><dd className="text-white">{eur(acct.cash)}</dd></div>
            <div className="flex justify-between"><dt>Valeur totale</dt><dd className="text-white">{eur(acct.equity)}</dd></div>
            <div className="flex justify-between"><dt>Résultat</dt><dd className={acct.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{acct.pnl >= 0 ? '+' : ''}{eur(acct.pnl)} ({acct.pnlPct.toFixed(2).replace('.', ',')} %)</dd></div>
          </dl>}
        </BCard>

        <BCard className="space-y-3">
          <div className="flex gap-1 overflow-x-auto text-xs" role="tablist">
            {([['pos', 'Position'], ['ord', `Ordres (${acct?.orders.length ?? 0})`], ['hist', 'Historique'], ['bot', 'Robot'], ['top', 'Classement']] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`shrink-0 rounded-full px-3 py-1.5 font-semibold ${tab === k ? 'bg-white text-black' : 'text-neutral-400'}`}>{l}</button>))}
          </div>
          {tab === 'pos' && acct && (acct.qty > 0 ? (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-3 gap-2">
                {[['Quantité', acct.qty.toLocaleString('fr-FR')], ['Prix moyen', px(acct.avg)], ['Plus/moins-value', `${((price / acct.avg - 1) * 100).toFixed(2).replace('.', ',')} %`]].map(([k, v]) => <div key={k} className="rounded-2xl border border-white/10 p-2"><div className="text-[11px] text-neutral-500">{k}</div><div className="font-semibold tabular-nums">{v}</div></div>)}
              </div>
              <p className="text-xs text-neutral-400">Stop loss : <b className="text-white">{acct.sl ? px(acct.sl) : '—'}</b> · Take profit : <b className="text-white">{acct.tp ? px(acct.tp) : '—'}</b></p>
              <div className="flex gap-2">
                <BButton variant="ghost" className="flex-1" onClick={() => act('protect', { sl: n(sl) || undefined, tp: n(tp) || undefined })}>Appliquer SL/TP saisis</BButton>
                <BButton variant="danger" className="flex-1" onClick={() => act('order', { side: 'sell', type: 'market', qty: acct.qty })}>Tout vendre</BButton>
              </div>
            </div>) : <p className="py-6 text-center text-sm text-neutral-500">Aucune position ouverte.</p>)}
          {tab === 'ord' && acct && (acct.orders.length ? <ul className="divide-y divide-white/[0.06] text-sm">{acct.orders.map((o) => (
            <li key={o.id} className="flex items-center justify-between py-2"><span className={o.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'}>{o.side === 'buy' ? 'Achat' : 'Vente'} limite</span><span className="tabular-nums">{o.qty} à {px(o.price)}</span><button onClick={() => act('cancel', { id: o.id })} className="text-xs text-neutral-400 underline">Annuler</button></li>))}</ul>
            : <p className="py-6 text-center text-sm text-neutral-500">Aucun ordre en attente.</p>)}
          {tab === 'hist' && acct && (acct.history.length ? <ul className="max-h-72 divide-y divide-white/[0.06] overflow-y-auto text-xs">{acct.history.map((f, i) => (
            <li key={i} className="flex justify-between gap-2 py-2"><span className="text-neutral-500">{new Date(f.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span><span className={f.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'}>{f.side === 'buy' ? 'Achat' : 'Vente'}</span><span className="tabular-nums">{f.qty} à {px(f.price)}</span><span className="text-neutral-500">{f.reason}</span></li>))}</ul>
            : <p className="py-6 text-center text-sm text-neutral-500">Aucune opération.</p>)}
          {tab === 'bot' && acct && (
            <div className="space-y-2">
              <p className="flex items-center gap-2 text-xs text-neutral-400"><Bot className="h-4 w-4" />Votre robot tourne sur le serveur, en temps réel, à chaque nouvelle bougie de 1 minute, même page fermée.
                <span className={`ml-auto rounded-full px-2 py-0.5 ${acct.bot?.on ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-neutral-500'}`}>{acct.bot?.on ? 'en marche' : 'arrêté'}</span></p>
              <textarea aria-label="Code du robot (NovaScript)" spellCheck={false} value={src} onChange={(e) => setSrc(e.target.value)} rows={11}
                className="w-full rounded-2xl border border-white/10 bg-[#0d0d0d] p-3 font-mono text-xs leading-5 text-emerald-200 outline-none focus:border-white/30" />
              {syntax ? <p className="text-xs text-rose-400">{syntax}</p> : <p className="text-xs text-emerald-400">Syntaxe correcte.</p>}
              <div className="flex flex-wrap gap-2">
                <BButton className="flex-1" disabled={!!syntax} loading={busy} onClick={() => act('bot', { src, on: true })}><Play className="h-4 w-4" />Enregistrer et démarrer</BButton>
                <BButton variant="ghost" disabled={!acct.bot?.on} onClick={() => act('bot', { src: acct.bot!.src, on: false })}><Square className="h-4 w-4" />Arrêter</BButton>
                <BButton variant="ghost" onClick={() => setSrc(EXAMPLE_BOT)}>Exemple</BButton>
              </div>
              <details className="text-xs text-neutral-400"><summary className="cursor-pointer">Aide NovaScript</summary>
                <p className="mt-2 leading-5">Valeurs : close, open, high, low, volume, position, cash, equity, bar_index · Indicateurs : sma, ema, rsi, highest, lowest (source, longueur) · crossover(a, b), crossunder(a, b), abs, min, max, round · Actions : buy(quantité), sell(quantité), sell_all(), log(valeur) · Conditions : if / else (lignes indentées), and, or, not · Commentaires : //</p></details>
              {!!acct.bot?.logs.length && <pre className="max-h-40 overflow-y-auto rounded-2xl bg-black/40 p-3 text-[11px] leading-5 text-neutral-400">{acct.bot.logs.join('\n')}</pre>}
            </div>)}
          {tab === 'top' && (board?.rows.length ? (
            <ol className="divide-y divide-white/[0.06] text-sm">{board.rows.map((r) => (
              <li key={r.address} className={`flex items-center gap-3 py-2 ${r.address === kp.address ? 'text-amber-300' : ''}`}>
                <span className="w-6 text-neutral-500">{r.rank <= 3 ? <Trophy className={`h-4 w-4 ${['text-amber-300', 'text-neutral-300', 'text-orange-400'][r.rank - 1]}`} /> : r.rank}</span>
                <span className="min-w-0 flex-1 truncate">{r.name ? `@${r.name}` : `${r.address.slice(0, 10)}…`}{r.bot && <Bot className="ml-1 inline h-3.5 w-3.5 text-neutral-500" aria-label="robot" />}</span>
                <span className="tabular-nums">{eur(r.equity, 0)}</span>
                <span className={`w-16 text-right tabular-nums ${r.pnlPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{r.pnlPct >= 0 ? '+' : ''}{r.pnlPct.toFixed(1).replace('.', ',')} %</span>
              </li>))}</ol>) : <p className="py-6 text-center text-sm text-neutral-500">Personne n’a encore tradé. Soyez le premier !</p>)}
        </BCard>
      </div>
      {acct && <button onClick={() => confirm('Remettre votre compte démo à 10 000 € démo ? Positions et historique seront effacés.') && act('reset', {})} className="text-xs text-neutral-500 underline">Réinitialiser mon compte démo</button>}
    </div>
  );
}
