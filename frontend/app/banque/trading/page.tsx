'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, ChevronLeft, ChevronRight, Maximize2, Minimize2, Play, Plus, RotateCcw, Square, Trophy, X, ZoomIn, ZoomOut } from 'lucide-react';
import { EXAMPLE_BOT, ScriptError, compileScript, signDemo } from '@nova/shared';
import { api, post } from '@/lib/api';
import { useWallet } from '@/lib/wallet';

interface Bar { t: number; o: number; h: number; l: number; c: number; v: number }
interface Market { symbol: string; price: number; tf: number; candles: Bar[] }
interface Account {
  cash: number; qty: number; avg: number; sl: number | null; tp: number | null; equity: number; pnl: number; pnlPct: number; price: number; startCash: number;
  orders: { id: string; side: 'buy' | 'sell'; price: number; qty: number; at: number }[]; history: { at: number; side: 'buy' | 'sell'; qty: number; price: number; reason: string }[];
  bot: { src: string; on: boolean; logs: string[] } | null;
}
interface Board { rows: { rank: number; address: string; name: string | null; equity: number; pnlPct: number; trades: number; bot: boolean }[] }

// Terminal organisé comme MetaTrader 5, aux couleurs de la banque NOVA (noir, anthracite, blanc).
const UP = '#34d399', DOWN = '#fb7185'; // mêmes vert et rouge que la banque
const TF = [[1, 'M1'], [5, 'M5'], [15, 'M15'], [60, 'H1']] as const;
const n2 = (v: number, d = 2) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const px = (v: number) => v.toFixed(5);
const sma = (bars: Bar[], n: number) => bars.map((_, i) => (i + 1 < n ? null : bars.slice(i + 1 - n, i + 1).reduce((s, b) => s + b.c, 0) / n));
const hm = (t: number) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const dt = (t: number) => new Date(t).toLocaleString('fr-FR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).replace(',', '');
const chrome = 'overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141414] text-white';
const tbtn = 'flex h-7 min-w-7 items-center justify-center gap-1 rounded-full px-2.5 text-[12px] text-neutral-300 transition hover:bg-white/10 hover:text-white disabled:opacity-40';
const input = 'h-8 w-full rounded-xl border border-white/10 bg-[#0d0d0d] px-3 text-right font-mono text-[12px] text-white outline-none focus:border-white/40';

type View = { count: number; off: number };

/** Zoom (molette, pincement, boutons) et déplacement (glisser) : `count` bougies visibles, `off` bougies cachées à droite. */
function useChartView(total: number, narrow: boolean) {
  const [view, setView] = useState<View>({ count: narrow ? 50 : 110, off: 0 });
  useEffect(() => setView({ count: narrow ? 50 : 110, off: 0 }), [narrow]); // la largeur d'écran n'est connue qu'après le premier rendu
  const fit = useCallback((v: View): View => {
    const count = Math.round(Math.min(Math.max(v.count, 15), Math.max(15, total)));
    return { count, off: Math.round(Math.min(Math.max(v.off, 0), Math.max(0, total - count))) };
  }, [total]);
  return { view: fit(view), set: (f: (v: View) => View) => setView((v) => fit(f(fit(v)))), reset: () => setView({ count: narrow ? 50 : 110, off: 0 }) };
}

type Fill = Account['history'][number];

function Chart({ all, price, showMa, narrow, view, set, reset, fills, tfMs, label }: { all: Bar[]; price: number; showMa: boolean; narrow: boolean; view: View; set: (f: (v: View) => View) => void; reset: () => void; fills: Fill[]; tfMs: number; label: string }) {
  const W = narrow ? 380 : 900, H = narrow ? 300 : 440, R = 64, top = 18, ch = H * 0.72, vt = top + ch + 6, vh = H * 0.14;
  const svg = useRef<SVGSVGElement>(null);
  const pts = useRef(new Map<number, number>()), drag = useRef<{ x: number; off: number; d?: number; count?: number } | null>(null);
  const end = all.length - view.off, bars = all.slice(Math.max(0, end - view.count), end);
  const ma20all = useMemo(() => sma(all, 20), [all]), ma50all = useMemo(() => sma(all, 50), [all]);
  const ma20 = ma20all.slice(Math.max(0, end - view.count), end), ma50 = ma50all.slice(Math.max(0, end - view.count), end);
  const perPx = () => { const w = svg.current?.getBoundingClientRect().width ?? W; return view.count / (w * (W - R) / W); };
  useEffect(() => {
    const el = svg.current; if (!el) return;
    const wheel = (e: WheelEvent) => { e.preventDefault(); set((v) => ({ ...v, count: v.count * (e.deltaY > 0 ? 1.12 : 1 / 1.12) })); };
    el.addEventListener('wheel', wheel, { passive: false }); // passive:false pour empêcher la page de défiler pendant le zoom
    return () => el.removeEventListener('wheel', wheel);
  }, [set]);
  const down = (e: React.PointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); pts.current.set(e.pointerId, e.clientX); drag.current = { x: e.clientX, off: view.off }; if (pts.current.size === 2) { const [a, b] = [...pts.current.values()]; drag.current = { x: e.clientX, off: view.off, d: Math.abs(a - b), count: view.count }; } };
  const move = (e: React.PointerEvent) => {
    if (!drag.current || !pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, e.clientX);
    const d = drag.current;
    if (pts.current.size === 2 && d.d) { const [a, b] = [...pts.current.values()]; const dist = Math.abs(a - b) || 1; set((v) => ({ ...v, count: d.count! * (d.d! / dist) })); }
    else set((v) => ({ ...v, off: d.off + (e.clientX - d.x) * perPx() }));
  };
  const release = (e: React.PointerEvent) => { pts.current.delete(e.pointerId); if (!pts.current.size) drag.current = null; };
  if (!bars.length) return <div style={{ aspectRatio: `${W}/${H}` }} className="w-full bg-[#0d0d0d]" />;
  const hi = Math.max(...bars.map((b) => b.h)), lo = Math.min(...bars.map((b) => b.l)), pad = (hi - lo) * 0.06 || 0.01;
  const y = (v: number) => top + ((hi + pad - v) / (hi - lo + 2 * pad)) * ch, step = (W - R) / bars.length, bw = Math.max(1, step * 0.6);
  const vmax = Math.max(...bars.map((b) => b.v)), x = (i: number) => i * step + step / 2;
  const line = (vals: (number | null)[]) => vals.map((v, i) => (v === null ? '' : `${vals[i - 1] == null ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join('');
  const ticks = Array.from({ length: 7 }, (_, i) => lo - pad + ((hi - lo + 2 * pad) * i) / 6);
  const every = Math.ceil(bars.length / (narrow ? 4 : 8));
  return (
    <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="block w-full cursor-crosshair touch-none select-none bg-[#0d0d0d]" onPointerDown={down} onPointerMove={move} onPointerUp={release} onPointerCancel={release} onDoubleClick={reset}
      role="img" aria-label={`Graphique ${label}, dernier prix ${px(price)}`} fontFamily="Inter, sans-serif">
      {ticks.map((v) => <g key={v}><line x1="0" x2={W - R} y1={y(v)} y2={y(v)} stroke="#1f1f1f" /><text x={W - R + 4} y={y(v) + 3.5} fontSize="10" fill="#737373">{v.toFixed(5)}</text></g>)}
      {bars.map((b, i) => (i % every === 0 ? <g key={b.t}><line x1={x(i)} x2={x(i)} y1={top} y2={vt + vh} stroke="#1f1f1f" /><text x={x(i) + 2} y={H - 3} fontSize="10" fill="#737373">{new Date(b.t).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</text></g> : null))}
      <line x1={W - R} x2={W - R} y1="0" y2={H} stroke="#262626" strokeWidth="1" />
      {bars.map((b, i) => {
        const bull = b.c >= b.o;
        return (
          <g key={b.t}>
            <line x1={x(i)} x2={x(i)} y1={vt + vh} y2={vt + vh - (b.v / vmax) * vh} stroke={bull ? UP : DOWN} strokeOpacity=".3" strokeWidth={Math.max(1, bw * 0.8)} />
            <line x1={x(i)} x2={x(i)} y1={y(b.h)} y2={y(b.l)} stroke={bull ? UP : DOWN} strokeWidth="1" />
            <rect x={x(i) - bw / 2} y={y(Math.max(b.o, b.c))} width={bw} height={Math.max(1, Math.abs(y(b.o) - y(b.c)))} fill={bull ? UP : DOWN}>
              <title>{`${dt(b.t)}\nOuv. ${px(b.o)}  Haut ${px(b.h)}  Bas ${px(b.l)}  Clôt. ${px(b.c)}\nVolume ${b.v}`}</title>
            </rect>
          </g>
        );
      })}
      {bars.map((b, i) => (['buy', 'sell'] as const).map((sd) => {
        const fs = fills.filter((f) => f.side === sd && f.at >= b.t && f.at < b.t + tfMs);
        if (!fs.length) return null;
        const buy = sd === 'buy', cx = x(i), s = Math.max(5, Math.min(8, bw)), y0 = buy ? y(b.l) + 6 : y(b.h) - 6;
        const p = buy ? `${cx},${y0} ${cx - s},${y0 + s * 1.4} ${cx + s},${y0 + s * 1.4}` : `${cx},${y0} ${cx - s},${y0 - s * 1.4} ${cx + s},${y0 - s * 1.4}`;
        return (
          <polygon key={`${b.t}-${sd}`} points={p} fill={buy ? UP : DOWN} stroke="#0d0d0d" strokeWidth="1">
            <title>{fs.map((f) => `${buy ? 'Achat' : 'Vente'} ${f.qty} à ${px(f.price)} (${f.reason}) · ${hm(f.at)}`).join('\n')}</title>
          </polygon>
        );
      }))}
      {showMa && <><path d={line(ma20)} fill="none" stroke="#fbbf24" strokeWidth="1.1" /><path d={line(ma50)} fill="none" stroke="#a78bfa" strokeWidth="1" /></>}
      {price >= lo - pad && price <= hi + pad && <>
        <line x1="0" x2={W - R} y1={y(price)} y2={y(price)} stroke="#fff" strokeOpacity=".35" strokeDasharray="3 3" />
        <rect x={W - R} y={y(price) - 7} width={R} height="14" fill="#fff" />
        <text x={W - R + 4} y={y(price) + 3.5} fontSize="10" fill="#000">{price.toFixed(5)}</text></>}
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
  const [tab, setTab] = useState<'trade' | 'hist' | 'journal' | 'expert' | 'top'>('trade');
  const [vol, setVol] = useState('100');
  const [dlg, setDlg] = useState(false);
  const [kind, setKind] = useState<'market' | 'buylimit' | 'selllimit'>('market');
  const [limit, setLimit] = useState(''); const [sl, setSl] = useState(''); const [tp, setTp] = useState('');
  const [src, setSrc] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [full, setFull] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => setNarrow(innerWidth < 640), []);

  const load = useCallback(async () => {
    try {
      const [m, a] = await Promise.all([api<Market>(`/demo/market?tf=${tf}&limit=300`), api<Account>(`/demo/account/${kp.address}`)]);
      setMarket(m); setAcct(a);
    } catch { /* réseau : nouvel essai au prochain tour */ }
  }, [tf, kp.address]);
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
  const all = market?.candles ?? [], cv = useChartView(all.length, narrow);
  const price = market?.price ?? 0, first = all.at(-Math.min(all.length, 1440 / tf))?.o ?? price, chg = first ? (price / first - 1) * 100 : 0;
  const n = (s: string) => Number(s.replace(',', '.'));
  const label = `NVC-DÉMO,${TF.find((t) => t[0] === tf)![1]}`;
  const market1 = (side: 'buy' | 'sell') => act('order', { side, type: 'market', qty: side === 'sell' ? Math.min(n(vol), acct?.qty ?? 0) || n(vol) : n(vol) });
  const sendDlg = async (side: 'buy' | 'sell') => {
    const limitOrder = kind !== 'market';
    if (await act('order', { side, type: limitOrder ? 'limit' : 'market', qty: n(vol), price: limitOrder ? n(limit) : undefined, sl: n(sl) || undefined, tp: n(tp) || undefined })) setDlg(false);
  };
  const tabs = [['trade', 'Trading'], ['hist', 'Historique'], ['journal', 'Journal'], ['expert', 'Experts'], ['top', 'Classement']] as const;
  const algo = !!acct?.bot?.on;

  return (
    <div className="space-y-2 text-[12px] text-white">
      <div role="note" className="rounded-2xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-[11px] text-amber-200">
        Compte DÉMO — cotations fictives et argent fictif (€D). Aucun lien avec le NVC réel, qui n’a pas de cours. Aucune transaction réelle.
      </div>

      <div ref={box} className={`${chrome} ${full ? 'overflow-auto' : ''}`}>
        {/* barre d'outils */}
        <div className="flex flex-wrap items-center gap-0.5 border-b border-white/[0.08] bg-[#1a1a1a] px-1 py-0.5">
          <button className={`${tbtn} font-semibold`} onClick={() => { setKind('market'); setDlg(true); }}><Plus className="h-3.5 w-3.5 text-white" />Nouvel ordre</button>
          <button className={`${tbtn} ${algo ? '!bg-white !text-black' : ''}`} disabled={!acct?.bot || busy || !!syntax} onClick={() => act('bot', { src: acct?.bot?.src ?? src, on: !algo })} title="Activer ou couper le robot (Expert)">
            <span className={`h-2.5 w-2.5 rounded-full ${algo ? 'bg-[#16a34a]' : 'bg-[#dc2626]'}`} />Algo Trading</button>
          <span className="mx-1 h-5 w-px bg-white/10" />
          {TF.map(([v, l]) => <button key={v} onClick={() => setTf(v)} aria-pressed={tf === v} className={`${tbtn} ${tf === v ? '!bg-white !text-black' : ''}`}>{l}</button>)}
          <span className="mx-1 h-5 w-px bg-white/10" />
          <button className={tbtn} aria-label="Zoomer" onClick={() => cv.set((v) => ({ ...v, count: v.count / 1.3 }))}><ZoomIn className="h-3.5 w-3.5" /></button>
          <button className={tbtn} aria-label="Dézoomer" onClick={() => cv.set((v) => ({ ...v, count: v.count * 1.3 }))}><ZoomOut className="h-3.5 w-3.5" /></button>
          <button className={tbtn} aria-label="Reculer dans le temps" onClick={() => cv.set((v) => ({ ...v, off: v.off + v.count / 3 }))}><ChevronLeft className="h-3.5 w-3.5" /></button>
          <button className={tbtn} aria-label="Avancer dans le temps" onClick={() => cv.set((v) => ({ ...v, off: v.off - v.count / 3 }))}><ChevronRight className="h-3.5 w-3.5" /></button>
          <button className={`${tbtn} ${cv.view.off ? 'text-white' : ''}`} onClick={cv.reset} title="Défilement automatique"><RotateCcw className="h-3.5 w-3.5" />{cv.view.off ? 'Revenir au direct' : ''}</button>
          <button className={`${tbtn} ${ma ? '!bg-white !text-black' : ''}`} onClick={() => setMa(!ma)}>MA 20/50</button>
          <button className={`${tbtn} ml-auto`} onClick={() => (full ? document.exitFullscreen() : box.current?.requestFullscreen())} aria-label={full ? 'Quitter le plein écran' : 'Plein écran'}>{full ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}</button>
        </div>

        <div className="grid lg:grid-cols-[280px_1fr]">
          {/* observation du marché + navigateur */}
          <div className="hidden border-r border-white/[0.08] bg-[#141414] lg:block">
            <div className="border-b border-white/[0.08] bg-[#1a1a1a] px-2 py-1 font-semibold">Observation du marché : {hm(Date.now())}</div>
            <table className="w-full"><thead><tr className="border-b border-white/[0.05] text-left text-[11px] text-neutral-400"><th className="px-2 py-0.5 font-normal">Symbole</th><th className="font-normal">Bid</th><th className="font-normal">Ask</th><th className="pr-2 text-right font-normal">Var.</th></tr></thead>
              <tbody><tr className="bg-white/[0.06] text-[11px]"><td className="whitespace-nowrap px-2 py-0.5">NVC-DÉMO</td><td className="pr-2 font-mono text-emerald-400">{px(price)}</td><td className="pr-2 font-mono text-emerald-400">{px(price)}</td><td className={`whitespace-nowrap pr-2 text-right font-mono ${chg >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{chg >= 0 ? '+' : ''}{n2(chg)}%</td></tr></tbody></table>
            <div className="mt-2 border-y border-white/[0.08] bg-[#1a1a1a] px-2 py-1 font-semibold">Navigateur</div>
            <ul className="space-y-0.5 px-2 py-1 text-[12px]">
              <li className="text-neutral-400">Comptes</li>
              <li className="pl-4 font-mono text-[11px]">Démo · {kp.address.slice(0, 12)}…</li>
              <li className="text-neutral-400">Indicateurs : MA 20, MA 50, volumes</li>
              <li className="text-neutral-400"><Bot className="inline h-3.5 w-3.5" /> Experts</li>
              <li className="pl-4"><button className="text-white hover:underline" onClick={() => setTab('expert')}>Robot NovaScript {algo ? '(actif)' : ''}</button></li>
            </ul>
          </div>

          {/* fenêtre du graphique */}
          <div className="relative bg-[#0d0d0d]">
            <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#1a1a1a] px-2 py-0.5 text-[11px]"><span>{label}</span><span className="text-neutral-400">Molette : zoom · glisser : défiler · double-clic : direct</span></div>
            {/* One Click Trading */}
            <div className="absolute left-2 top-8 z-10 flex items-stretch overflow-hidden rounded-xl border border-white/10 bg-[#141414] shadow-2xl">
              <button disabled={busy || !(n(vol) > 0)} onClick={() => market1('sell')} className="w-[88px] bg-rose-500/90 px-2 py-1 text-left text-black transition hover:bg-rose-400 disabled:opacity-60">
                <div className="text-[10px] font-bold">SELL</div><div className="font-mono text-[15px] font-bold leading-4">{price.toFixed(5).slice(0, -2)}<sup className="text-[11px]">{price.toFixed(5).slice(-2)}</sup></div></button>
              <input aria-label="Volume" value={vol} onChange={(e) => setVol(e.target.value)} inputMode="decimal" className="w-16 bg-[#0d0d0d] text-center font-mono text-[12px] text-white outline-none" />
              <button disabled={busy || !(n(vol) > 0)} onClick={() => market1('buy')} className="w-[88px] bg-emerald-400/90 px-2 py-1 text-right text-black transition hover:bg-emerald-300 disabled:opacity-60">
                <div className="text-[10px] font-bold">BUY</div><div className="font-mono text-[15px] font-bold leading-4">{price.toFixed(5).slice(0, -2)}<sup className="text-[11px]">{price.toFixed(5).slice(-2)}</sup></div></button>
            </div>
            <Chart all={all} price={price} showMa={ma} narrow={narrow} view={cv.view} set={cv.set} reset={cv.reset} fills={acct?.history ?? []} tfMs={tf * 60_000} label={label} />
          </div>
        </div>
      </div>
      {err && <p role="alert" className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-300">{err}</p>}

      {/* boîte à outils */}
      <div className={chrome}>
        <div className="overflow-x-auto">
          {tab === 'trade' && acct && (
            <table className="w-full min-w-[720px]">
              <thead><tr className="border-b border-white/[0.08] bg-[#1a1a1a] text-left">{['Symbole', 'Ticket', 'Heure', 'Type', 'Volume', 'Prix', 'S / L', 'T / P', 'Prix', 'Profit', ''].map((h, i) => <th key={i} className="border-r border-white/[0.05] px-2 py-0.5 font-normal">{h}</th>)}</tr></thead>
              <tbody>
                {acct.qty > 0 && <tr className="border-b border-white/[0.05]">
                  <td className="px-2 py-0.5">nvc-démo</td><td className="px-2 font-mono">{(acct.history.find((f) => f.side === 'buy')?.at ?? 0) % 1e8}</td><td className="px-2 font-mono">{dt(acct.history.find((f) => f.side === 'buy')?.at ?? Date.now())}</td>
                  <td className="px-2">buy</td><td className="px-2 font-mono">{acct.qty}</td><td className="px-2 font-mono">{px(acct.avg)}</td>
                  <td className="px-2 font-mono">{acct.sl ? px(acct.sl) : '0.00000'}</td><td className="px-2 font-mono">{acct.tp ? px(acct.tp) : '0.00000'}</td><td className="px-2 font-mono">{px(price)}</td>
                  <td className={`px-2 text-right font-mono ${price >= acct.avg ? 'text-emerald-400' : 'text-rose-400'}`}>{n2((price - acct.avg) * acct.qty)}</td>
                  <td className="px-2 text-right"><button title="Clôturer la position" aria-label="Clôturer la position" onClick={() => act('order', { side: 'sell', type: 'market', qty: acct.qty })}><X className="h-3.5 w-3.5" /></button></td>
                </tr>}
                {acct.orders.map((o) => <tr key={o.id} className="border-b border-white/[0.05] text-neutral-400">
                  <td className="px-2 py-0.5">nvc-démo</td><td className="px-2 font-mono">{o.id.slice(0, 8)}</td><td className="px-2 font-mono">{dt(o.at)}</td><td className="px-2">{o.side === 'buy' ? 'buy limit' : 'sell limit'}</td>
                  <td className="px-2 font-mono">{o.qty}</td><td className="px-2 font-mono">{px(o.price)}</td><td className="px-2 font-mono">—</td><td className="px-2 font-mono">—</td><td className="px-2 font-mono">{px(price)}</td><td className="px-2 text-right">en attente</td>
                  <td className="px-2 text-right"><button title="Supprimer l'ordre" aria-label="Supprimer l'ordre" onClick={() => act('cancel', { id: o.id })}><X className="h-3.5 w-3.5" /></button></td>
                </tr>)}
                <tr className="bg-[#1a1a1a] font-semibold"><td colSpan={11} className="px-2 py-0.5">
                  Solde : {n2(acct.cash + acct.qty * acct.avg)} €D&nbsp;&nbsp; Équité : {n2(acct.equity)}&nbsp;&nbsp; Marge libre : {n2(acct.cash)}&nbsp;&nbsp;
                  <span className={acct.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}>Profit total : {n2(acct.pnl)} ({n2(acct.pnlPct)} %)</span>
                </td></tr>
              </tbody>
            </table>)}
          {tab === 'hist' && acct && (
            <table className="w-full min-w-[560px]">
              <thead><tr className="border-b border-white/[0.08] bg-[#1a1a1a] text-left">{['Heure', 'Symbole', 'Type', 'Volume', 'Prix', 'Origine'].map((h) => <th key={h} className="border-r border-white/[0.05] px-2 py-0.5 font-normal">{h}</th>)}</tr></thead>
              <tbody>{acct.history.slice(0, 100).map((f, i) => <tr key={i} className="border-b border-white/[0.05]"><td className="px-2 py-0.5 font-mono">{dt(f.at)}</td><td className="px-2">nvc-démo</td><td className={`px-2 ${f.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'}`}>{f.side}</td><td className="px-2 font-mono">{f.qty}</td><td className="px-2 font-mono">{px(f.price)}</td><td className="px-2 text-neutral-400">{f.reason}</td></tr>)}</tbody>
            </table>)}
          {tab === 'journal' && <pre className="h-48 overflow-y-auto p-2 font-mono text-[11px] leading-5">{acct?.bot?.logs.length ? acct.bot.logs.join('\n') : 'Aucun message.'}</pre>}
          {tab === 'expert' && acct && (
            <div className="grid gap-2 p-2 lg:grid-cols-[1fr_300px]">
              <div>
                <div className="flex items-center gap-1 border border-b-0 border-white/[0.08] bg-[#1a1a1a] px-1 py-0.5">
                  <span className="mr-auto px-1 font-semibold">MetaEditor — robot.nvs</span>
                  <button className={tbtn} onClick={() => setSrc(EXAMPLE_BOT)}>Exemple</button>
                  <button className={tbtn} disabled={!algo || busy} onClick={() => act('bot', { src: acct.bot!.src, on: false })}><Square className="h-3 w-3" />Arrêter</button>
                  <button className={`${tbtn} font-semibold`} disabled={!!syntax || busy} onClick={() => act('bot', { src, on: true })}><Play className="h-3 w-3 text-[#16a34a]" />Compiler et lancer</button>
                </div>
                <textarea aria-label="Code du robot (NovaScript)" spellCheck={false} value={src} onChange={(e) => setSrc(e.target.value)} rows={14}
                  className="w-full rounded-b-none border border-white/[0.08] bg-[#0d0d0d] p-3 font-mono text-[12px] leading-5 text-emerald-200 outline-none focus:border-white/40" />
                <div className={`border border-t-0 border-white/[0.08] px-2 py-0.5 font-mono text-[11px] ${syntax ? 'bg-rose-500/10 text-rose-300' : 'bg-[#1a1a1a] text-emerald-400'}`}>{syntax || '0 erreur(s), 0 avertissement(s) — compilation réussie'}</div>
              </div>
              <div className="space-y-1 text-[11px] text-neutral-300">
                <div className="font-semibold">Référence NovaScript</div>
                <p className="leading-5"><b>Valeurs</b> close, open, high, low, volume, position, cash, equity, bar_index<br /><b>Indicateurs</b> sma, ema, rsi, highest, lowest (source, longueur)<br /><b>Signaux</b> crossover(a, b), crossunder(a, b) · abs, min, max, round<br /><b>Ordres</b> buy(qté), sell(qté), sell_all(), log(valeur)<br /><b>Logique</b> if / else (indentation), and, or, not · // commentaire</p>
                <p className="leading-5 text-neutral-400">Le robot s’exécute sur le serveur à chaque nouvelle bougie M1, même terminal fermé. Ses messages apparaissent dans l’onglet Journal.</p>
              </div>
            </div>)}
          {tab === 'top' && (
            <table className="w-full min-w-[460px]">
              <thead><tr className="border-b border-white/[0.08] bg-[#1a1a1a] text-left">{['#', 'Trader', 'Équité', 'Performance', 'Trades'].map((h) => <th key={h} className="border-r border-white/[0.05] px-2 py-0.5 font-normal">{h}</th>)}</tr></thead>
              <tbody>{board?.rows.length ? board.rows.map((r) => (
                <tr key={r.address} className={`border-b border-white/[0.05] ${r.address === kp.address ? 'bg-white/[0.06]' : ''}`}>
                  <td className="px-2 py-0.5">{r.rank <= 3 ? <Trophy className={`inline h-3.5 w-3.5 ${['text-[#d4a017]', 'text-[#9ca3af]', 'text-[#b45309]'][r.rank - 1]}`} aria-label={`${r.rank}e`} /> : r.rank}</td>
                  <td className="px-2">{r.name ? `@${r.name}` : `${r.address.slice(0, 12)}…`} {r.bot && <Bot className="inline h-3 w-3 text-neutral-400" aria-label="robot" />}</td>
                  <td className="px-2 font-mono">{n2(r.equity)}</td>
                  <td className={`px-2 font-mono ${r.pnlPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{r.pnlPct >= 0 ? '+' : ''}{n2(r.pnlPct)} %</td>
                  <td className="px-2 font-mono">{r.trades}</td></tr>)) : <tr><td colSpan={5} className="px-2 py-3 text-center text-neutral-400">Aucun trader pour l’instant.</td></tr>}</tbody>
            </table>)}
        </div>
        <div className="flex overflow-x-auto border-t border-white/[0.08] bg-[#1a1a1a]" role="tablist">
          <span className="shrink-0 border-r border-white/[0.08] px-2 py-1 font-semibold text-neutral-400">Boîte à outils</span>
          {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`shrink-0 border-r border-white/[0.08] px-3 py-1 ${tab === k ? 'bg-white font-semibold text-black' : 'text-neutral-400 hover:bg-white/10 hover:text-white'}`}>{l}</button>)}
          {acct && <button onClick={() => confirm('Remettre votre compte démo à 10 000 €D ? Positions et historique seront effacés.') && act('reset', {})} className="ml-auto shrink-0 px-2 text-[11px] text-neutral-400 underline">Réinitialiser le compte</button>}
        </div>
      </div>

      {/* fenêtre « Nouvel ordre » */}
      {dlg && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-3" onClick={() => !busy && setDlg(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="ord-title" className="w-full max-w-[460px] overflow-hidden rounded-3xl border border-white/10 bg-[#1a1a1a] text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 font-semibold"><span id="ord-title">Ordre : NVC-DÉMO</span><button aria-label="Fermer" onClick={() => setDlg(false)} className="rounded-full p-1 text-neutral-400 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button></div>
            <div className="space-y-3 p-4">
              <div className="grid grid-cols-[110px_1fr] items-center gap-x-2 gap-y-1.5">
                <label htmlFor="d-type">Type :</label>
                <select id="d-type" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="h-8 rounded-xl border border-white/10 bg-[#0d0d0d] px-2 text-[12px] text-white">
                  <option value="market">Exécution au marché</option><option value="buylimit">Ordre en attente : Buy Limit</option><option value="selllimit">Ordre en attente : Sell Limit</option></select>
                <label htmlFor="d-vol">Volume :</label><input id="d-vol" className={input} value={vol} onChange={(e) => setVol(e.target.value)} inputMode="decimal" />
                {kind !== 'market' && <><label htmlFor="d-lim">Prix :</label><input id="d-lim" className={input} value={limit} onChange={(e) => setLimit(e.target.value)} inputMode="decimal" placeholder={px(price)} /></>}
                <label htmlFor="d-sl">Stop Loss :</label><input id="d-sl" className={input} value={sl} onChange={(e) => setSl(e.target.value)} inputMode="decimal" placeholder="0.00000" />
                <label htmlFor="d-tp">Take Profit :</label><input id="d-tp" className={input} value={tp} onChange={(e) => setTp(e.target.value)} inputMode="decimal" placeholder="0.00000" />
              </div>
              <div className="py-1 text-center font-mono text-[22px]"><span className="text-rose-400">{px(price)}</span> <span className="text-neutral-600">/</span> <span className="text-emerald-400">{px(price)}</span></div>
              {err && <p role="alert" className="text-rose-300">{err}</p>}
              <div className="grid grid-cols-2 gap-2">
                {kind !== 'buylimit' && <button disabled={busy} onClick={() => sendDlg('sell')} className={`rounded-full bg-rose-500 py-2.5 font-semibold text-black hover:bg-rose-400 ${kind === 'selllimit' ? 'col-span-2' : ''}`}>{kind === 'market' ? 'Vendre au marché' : 'Placer Sell Limit'}</button>}
                {kind !== 'selllimit' && <button disabled={busy} onClick={() => sendDlg('buy')} className={`rounded-full bg-emerald-400 py-2.5 font-semibold text-black hover:bg-emerald-300 ${kind === 'buylimit' ? 'col-span-2' : ''}`}>{kind === 'market' ? 'Acheter au marché' : 'Placer Buy Limit'}</button>}
              </div>
              <p className="text-[10px] text-neutral-500">Compte démo : argent et cotations fictifs. S/L et T/P s’appliquent à la position acheteuse.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
