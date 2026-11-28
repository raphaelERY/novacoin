'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Maximize2, Minimize2, Play, Square, Trophy } from 'lucide-react';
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

// Couleurs et formes des plateformes de trading : panneaux plats, bordures fines, chiffres en monospace.
const UP = '#0ecb81', DOWN = '#f6465d';
const panel = 'border border-[#1f2329] bg-[#0f1216]';
const field = 'w-full rounded-[4px] border border-[#2b3139] bg-[#161a1f] px-3 py-2 font-mono text-[13px] text-[#eaecef] outline-none placeholder:text-[#5e6673] focus:border-[#f0b90b]';
const lab = 'mb-1 block text-[11px] text-[#848e9c]';
const TF = [[1, '1m'], [5, '5m'], [15, '15m'], [60, '1h']] as const;
const n2 = (v: number, d = 2) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const px = (v: number) => n2(v, 4);
const sma = (bars: Bar[], n: number) => bars.map((_, i) => (i + 1 < n ? null : bars.slice(i + 1 - n, i + 1).reduce((s, b) => s + b.c, 0) / n));
const hm = (t: number) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

type View = { count: number; off: number };

/** Zoom (molette, pincement, boutons) et déplacement (glisser) : `count` bougies visibles, `off` bougies cachées à droite. */
function useChartView(total: number, narrow: boolean) {
  const [view, setView] = useState<View>({ count: narrow ? 50 : 110, off: 0 });
  const fit = useCallback((v: View): View => {
    const count = Math.round(Math.min(Math.max(v.count, 15), Math.max(15, total)));
    return { count, off: Math.round(Math.min(Math.max(v.off, 0), Math.max(0, total - count))) };
  }, [total]);
  return { view: fit(view), set: (f: (v: View) => View) => setView((v) => fit(f(fit(v)))), reset: () => setView({ count: narrow ? 50 : 110, off: 0 }) };
}

type Fill = Account['history'][number];

function Chart({ all, price, showMa, narrow, view, set, reset, fills, tfMs }: { all: Bar[]; price: number; showMa: boolean; narrow: boolean; view: View; set: (f: (v: View) => View) => void; reset: () => void; fills: Fill[]; tfMs: number }) {
  const W = narrow ? 380 : 900, H = narrow ? 300 : 460, R = 62, top = 26, ch = H * 0.68, vt = top + ch + 8, vh = H * 0.17;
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
  if (!bars.length) return <div style={{ aspectRatio: `${W}/${H}` }} className="w-full" />;
  const hi = Math.max(...bars.map((b) => b.h)), lo = Math.min(...bars.map((b) => b.l)), pad = (hi - lo) * 0.08 || 0.01;
  const y = (v: number) => top + ((hi + pad - v) / (hi - lo + 2 * pad)) * ch, step = (W - R) / bars.length, bw = Math.max(1, step * 0.7);
  const vmax = Math.max(...bars.map((b) => b.v)), x = (i: number) => i * step + step / 2;
  const line = (vals: (number | null)[]) => vals.map((v, i) => (v === null ? '' : `${vals[i - 1] == null ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join('');
  const ticks = Array.from({ length: 6 }, (_, i) => lo - pad + ((hi - lo + 2 * pad) * i) / 5), last = bars.at(-1)!, up = last.c >= last.o;
  const m20 = ma20.at(-1), m50 = ma50.at(-1);
  return (
    <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="block w-full cursor-crosshair touch-none select-none" onPointerDown={down} onPointerMove={move} onPointerUp={release} onPointerCancel={release} onDoubleClick={reset} role="img" aria-label={`Graphique en bougies NVC-DÉMO, dernier prix ${px(price)}`} fontFamily="ui-monospace, 'JetBrains Mono', monospace">
      {ticks.map((v) => <g key={v}><line x1="0" x2={W - R} y1={y(v)} y2={y(v)} stroke="#1c2127" /><text x={W - R + 6} y={y(v) + 3.5} fontSize="10" fill="#5e6673">{v.toFixed(4)}</text></g>)}
      {bars.map((_, i) => (i % Math.ceil(bars.length / 6) === 0 ? <line key={i} x1={x(i)} x2={x(i)} y1={top} y2={vt + vh} stroke="#161a1f" /> : null))}
      <text x="6" y="14" fontSize="10.5" fill="#848e9c">O <tspan fill={up ? UP : DOWN}>{last.o.toFixed(4)}</tspan>  H <tspan fill={up ? UP : DOWN}>{last.h.toFixed(4)}</tspan>  B <tspan fill={up ? UP : DOWN}>{last.l.toFixed(4)}</tspan>  C <tspan fill={up ? UP : DOWN}>{last.c.toFixed(4)}</tspan>{!narrow && <>  Vol <tspan fill="#eaecef">{last.v}</tspan></>}</text>
      {showMa && <text x="6" y={top + 10} fontSize="10" fill="#848e9c">MM20 <tspan fill="#f0b90b">{m20?.toFixed(4) ?? '—'}</tspan>  MM50 <tspan fill="#b48cff">{m50?.toFixed(4) ?? '—'}</tspan></text>}
      {bars.map((b, i) => {
        const col = b.c >= b.o ? UP : DOWN;
        return (
          <g key={b.t}>
            <rect x={x(i) - bw / 2} y={vt + vh - (b.v / vmax) * vh} width={bw} height={(b.v / vmax) * vh} fill={col} opacity=".35" />
            <line x1={x(i)} x2={x(i)} y1={y(b.h)} y2={y(b.l)} stroke={col} strokeWidth="1" />
            <rect x={x(i) - bw / 2} y={y(Math.max(b.o, b.c))} width={bw} height={Math.max(1, Math.abs(y(b.o) - y(b.c)))} fill={col}>
              <title>{`${new Date(b.t).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}  O ${px(b.o)}  H ${px(b.h)}  B ${px(b.l)}  C ${px(b.c)}  Vol ${b.v}`}</title>
            </rect>
          </g>
        );
      })}
      {bars.map((b, i) => (['buy', 'sell'] as const).map((sd) => {
        const fs = fills.filter((f) => f.side === sd && f.at >= b.t && f.at < b.t + tfMs);
        if (!fs.length) return null;
        const buy = sd === 'buy', cx = x(i), s = Math.max(5, Math.min(8, bw)), y0 = buy ? y(b.l) + 6 : y(b.h) - 6;
        const pts = buy ? `${cx},${y0} ${cx - s},${y0 + s * 1.4} ${cx + s},${y0 + s * 1.4}` : `${cx},${y0} ${cx - s},${y0 - s * 1.4} ${cx + s},${y0 - s * 1.4}`;
        return (
          <polygon key={`${b.t}-${sd}`} points={pts} fill={buy ? UP : DOWN} stroke="#0b0e11" strokeWidth="1">
            <title>{fs.map((f) => `${buy ? 'Achat' : 'Vente'} ${f.qty} à ${px(f.price)} (${f.reason}) · ${hm(f.at)}`).join('\n')}</title>
          </polygon>
        );
      }))}
      {showMa && <><path d={line(ma20)} fill="none" stroke="#f0b90b" strokeWidth="1.1" /><path d={line(ma50)} fill="none" stroke="#b48cff" strokeWidth="1.1" /></>}
      {price >= lo - pad && price <= hi + pad && <>
        <line x1="0" x2={W - R} y1={y(price)} y2={y(price)} stroke={up ? UP : DOWN} strokeDasharray="2 3" strokeOpacity=".8" />
        <rect x={W - R} y={y(price) - 8} width={R} height="16" fill={up ? UP : DOWN} />
        <text x={W - R + 6} y={y(price) + 3.5} fontSize="10" fontWeight="700" fill="#0b0e11">{price.toFixed(4)}</text></>}
      <line x1="0" x2={W} y1={vt - 4} y2={vt - 4} stroke="#1f2329" />
      {bars.map((b, i) => (i % Math.ceil(bars.length / 6) === 0 ? <text key={b.t} x={x(i) + 3} y={H - 3} fontSize="10" fill="#5e6673">{hm(b.t)}</text> : null))}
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
  const all = market?.candles ?? [], cv = useChartView(all.length, narrow), end = all.length - cv.view.off;
  const bars = all.slice(Math.max(0, end - cv.view.count), end), price = market?.price ?? 0, first = bars[0]?.o ?? price, chg = first ? (price / first - 1) * 100 : 0;
  const hi = bars.length ? Math.max(...bars.map((b) => b.h)) : 0, lo = bars.length ? Math.min(...bars.map((b) => b.l)) : 0, vol = bars.reduce((s, b) => s + b.v, 0);
  const n = (s: string) => Number(s.replace(',', '.'));
  const maxQty = acct ? (side === 'buy' ? acct.cash / (type === 'limit' && n(limit) > 0 ? n(limit) : price || 1) : acct.qty) : 0;
  const total = n(qty) > 0 ? n(qty) * (type === 'limit' && n(limit) > 0 ? n(limit) : price) : 0;
  const tabs = [['pos', 'Position'], ['ord', `Ordres ouverts (${acct?.orders.length ?? 0})`], ['hist', 'Historique'], ['bot', 'Robot NovaScript'], ['top', 'Classement']] as const;

  return (
    <div className="space-y-2 font-sans text-[13px] text-[#eaecef]">
      <div role="note" className="rounded-[4px] border border-[#f0b90b]/30 bg-[#f0b90b]/[0.06] px-3 py-1.5 text-[11px] text-[#f0b90b]">
        MODE DÉMO — prix fictifs et argent fictif (« € démo »). Sans lien avec le NVC réel, qui n’a pas de cours. Aucun achat ni vente réels.
      </div>

      {/* bandeau de marché */}
      <div className={`${panel} flex flex-wrap items-center gap-x-6 gap-y-1 rounded-[4px] px-3 py-2`}>
        <div><div className="text-[15px] font-semibold">NVC-DÉMO<span className="text-[#848e9c]">/€D</span></div><div className="text-[11px] text-[#848e9c]">Marché simulé</div></div>
        <div className={`font-mono text-[20px] ${chg >= 0 ? 'text-[#0ecb81]' : 'text-[#f6465d]'}`}>{price ? px(price) : '—'}</div>
        {[['Variation', `${chg >= 0 ? '+' : ''}${n2(chg)} %`, chg >= 0 ? 'text-[#0ecb81]' : 'text-[#f6465d]'], ['Haut', hi ? px(hi) : '—', ''], ['Bas', lo ? px(lo) : '—', ''], ['Volume', vol.toLocaleString('fr-FR'), '']].map(([k, v, c]) => (
          <div key={k}><div className="text-[11px] text-[#848e9c]">{k} ({TF.find((t) => t[0] === tf)![1]} × {bars.length})</div><div className={`font-mono ${c}`}>{v}</div></div>
        ))}
      </div>

      <div className="grid gap-2 lg:grid-cols-[1fr_320px]">
        {/* graphique */}
        <div ref={box} className={`${panel} rounded-[4px] ${full ? 'overflow-auto p-2' : ''}`}>
          <div className="flex items-center gap-1 border-b border-[#1f2329] px-2 py-1.5 text-[12px]">
            {TF.map(([v, l]) => <button key={v} onClick={() => setTf(v)} aria-pressed={tf === v} className={`rounded-[3px] px-2 py-0.5 ${tf === v ? 'bg-[#2b3139] text-[#eaecef]' : 'text-[#848e9c] hover:text-[#eaecef]'}`}>{l}</button>)}
            <span className="mx-2 h-4 w-px bg-[#2b3139]" />
            <button onClick={() => setMa(!ma)} aria-pressed={ma} className={`rounded-[3px] px-2 py-0.5 ${ma ? 'text-[#f0b90b]' : 'text-[#848e9c]'}`}>Indicateurs : MM 20/50</button>
            <span className="ml-auto flex items-center gap-0.5">
              <button onClick={() => cv.set((v) => ({ ...v, count: v.count / 1.3 }))} aria-label="Zoomer" className="rounded-[3px] px-2 py-0.5 text-[#848e9c] hover:text-[#eaecef]">+</button>
              <button onClick={() => cv.set((v) => ({ ...v, count: v.count * 1.3 }))} aria-label="Dézoomer" className="rounded-[3px] px-2 py-0.5 text-[#848e9c] hover:text-[#eaecef]">−</button>
              <button onClick={() => cv.set((v) => ({ ...v, off: v.off + v.count / 3 }))} aria-label="Reculer dans le temps" className="rounded-[3px] px-2 py-0.5 text-[#848e9c] hover:text-[#eaecef]">‹</button>
              <button onClick={() => cv.set((v) => ({ ...v, off: v.off - v.count / 3 }))} aria-label="Avancer dans le temps" className="rounded-[3px] px-2 py-0.5 text-[#848e9c] hover:text-[#eaecef]">›</button>
              <button onClick={cv.reset} className={`rounded-[3px] px-2 py-0.5 text-[11px] ${cv.view.off ? 'text-[#f0b90b]' : 'text-[#848e9c]'}`}>{cv.view.off ? 'Revenir au direct' : 'Direct'}</button>
            </span>
            <button onClick={() => (full ? document.exitFullscreen() : box.current?.requestFullscreen())} aria-label={full ? 'Quitter le plein écran' : 'Plein écran'} className="rounded-[3px] p-1 text-[#848e9c] hover:text-[#eaecef]">
              {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</button>
          </div>
          <Chart all={all} price={price} showMa={ma} narrow={narrow} view={cv.view} set={cv.set} reset={cv.reset} fills={acct?.history ?? []} tfMs={tf * 60_000} />
          <p className="px-2 pb-1.5 text-[10px] text-[#5e6673]">Molette ou pincement : zoom · glisser : se déplacer · double-clic : revenir au direct</p>
        </div>

        {/* passage d'ordre */}
        <div className={`${panel} space-y-3 rounded-[4px] p-3`}>
          <div className="grid grid-cols-2 border-b border-[#1f2329]">
            {(['buy', 'sell'] as const).map((s) => <button key={s} onClick={() => setSide(s)} className={`-mb-px border-b-2 py-2 font-semibold ${side === s ? (s === 'buy' ? 'border-[#0ecb81] text-[#0ecb81]' : 'border-[#f6465d] text-[#f6465d]') : 'border-transparent text-[#848e9c]'}`}>{s === 'buy' ? 'Acheter' : 'Vendre'}</button>)}
          </div>
          <div className="flex gap-3 text-[12px]">{(['market', 'limit'] as const).map((t) => <button key={t} onClick={() => setType(t)} className={type === t ? 'text-[#eaecef]' : 'text-[#848e9c]'}>{t === 'market' ? 'Marché' : 'Limite'}</button>)}</div>
          {type === 'limit' && <div><label htmlFor="lim" className={lab}>Prix (€D)</label><input id="lim" className={field} inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder={price ? px(price) : ''} /></div>}
          <div><label htmlFor="qty" className={lab}>Quantité (NVC-DÉMO)</label><input id="qty" className={field} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0,0000" />
            <div className="mt-1.5 grid grid-cols-4 gap-1">{[25, 50, 75, 100].map((p) => <button key={p} onClick={() => setQty(String(Math.floor(maxQty * p) / 100))} className="rounded-[3px] border border-[#2b3139] py-0.5 text-[11px] text-[#848e9c] hover:border-[#5e6673] hover:text-[#eaecef]">{p} %</button>)}</div></div>
          {side === 'buy' && <div className="grid grid-cols-2 gap-2">
            <div><label htmlFor="sl" className={lab}>Stop loss</label><input id="sl" className={field} inputMode="decimal" value={sl} onChange={(e) => setSl(e.target.value)} placeholder="Prix" /></div>
            <div><label htmlFor="tp" className={lab}>Take profit</label><input id="tp" className={field} inputMode="decimal" value={tp} onChange={(e) => setTp(e.target.value)} placeholder="Prix" /></div></div>}
          <dl className="space-y-0.5 text-[12px] text-[#848e9c]">
            <div className="flex justify-between"><dt>Disponible</dt><dd className="font-mono text-[#eaecef]">{acct ? (side === 'buy' ? `${n2(acct.cash)} €D` : `${acct.qty} NVC-D`) : '—'}</dd></div>
            <div className="flex justify-between"><dt>Total</dt><dd className="font-mono text-[#eaecef]">{n2(total)} €D</dd></div>
          </dl>
          {err && <p role="alert" className="text-[12px] text-[#f6465d]">{err}</p>}
          <button disabled={busy || !(n(qty) > 0)} onClick={async () => { if (await act('order', { side, type, qty: n(qty), price: n(limit) || undefined, sl: n(sl) || undefined, tp: n(tp) || undefined })) setQty(''); }}
            className={`w-full rounded-[4px] py-2.5 font-semibold text-white transition disabled:opacity-40 ${side === 'buy' ? 'bg-[#0ecb81] hover:bg-[#0bb874]' : 'bg-[#f6465d] hover:bg-[#e43f55]'}`}>
            {side === 'buy' ? 'Acheter' : 'Vendre'} NVC-DÉMO
          </button>
          {acct && <dl className="space-y-0.5 border-t border-[#1f2329] pt-2 text-[12px] text-[#848e9c]">
            <div className="flex justify-between"><dt>Valeur du compte</dt><dd className="font-mono text-[#eaecef]">{n2(acct.equity)} €D</dd></div>
            <div className="flex justify-between"><dt>Résultat total</dt><dd className={`font-mono ${acct.pnl >= 0 ? 'text-[#0ecb81]' : 'text-[#f6465d]'}`}>{acct.pnl >= 0 ? '+' : ''}{n2(acct.pnl)} ({n2(acct.pnlPct)} %)</dd></div>
          </dl>}
        </div>
      </div>

      {/* tableau du bas */}
      <div className={`${panel} rounded-[4px]`}>
        <div className="flex overflow-x-auto border-b border-[#1f2329] text-[12px]" role="tablist">
          {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px shrink-0 border-b-2 px-3 py-2 ${tab === k ? 'border-[#f0b90b] text-[#eaecef]' : 'border-transparent text-[#848e9c] hover:text-[#eaecef]'}`}>{l}</button>)}
        </div>
        <div className="overflow-x-auto p-3">
          {tab === 'pos' && acct && (acct.qty > 0 ? (
            <table className="w-full min-w-[560px] text-[12px]"><thead><tr className="text-left text-[#848e9c]"><th className="pb-2 font-normal">Marché</th><th className="font-normal">Quantité</th><th className="font-normal">Prix d’entrée</th><th className="font-normal">Prix actuel</th><th className="font-normal">P&L</th><th className="font-normal">SL / TP</th><th /></tr></thead>
              <tbody><tr className="font-mono">
                <td className="py-1.5 font-sans">NVC-DÉMO</td><td>{acct.qty}</td><td>{px(acct.avg)}</td><td>{px(price)}</td>
                <td className={price >= acct.avg ? 'text-[#0ecb81]' : 'text-[#f6465d]'}>{n2((price - acct.avg) * acct.qty)} ({n2((price / acct.avg - 1) * 100)} %)</td>
                <td>{acct.sl ? px(acct.sl) : '—'} / {acct.tp ? px(acct.tp) : '—'}</td>
                <td className="space-x-3 text-right font-sans"><button onClick={() => act('protect', { sl: n(sl) || undefined, tp: n(tp) || undefined })} className="text-[#f0b90b] hover:underline">Modifier SL/TP</button><button onClick={() => act('order', { side: 'sell', type: 'market', qty: acct.qty })} className="text-[#f6465d] hover:underline">Clôturer</button></td>
              </tr></tbody></table>) : <p className="py-4 text-center text-[#5e6673]">Aucune position ouverte.</p>)}
          {tab === 'ord' && acct && (acct.orders.length ? (
            <table className="w-full min-w-[480px] text-[12px]"><thead><tr className="text-left text-[#848e9c]"><th className="pb-2 font-normal">Heure</th><th className="font-normal">Type</th><th className="font-normal">Sens</th><th className="font-normal">Prix</th><th className="font-normal">Quantité</th><th /></tr></thead>
              <tbody>{acct.orders.map((o) => <tr key={o.id} className="font-mono"><td className="py-1.5">{hm(o.at)}</td><td className="font-sans">Limite</td><td className={o.side === 'buy' ? 'text-[#0ecb81]' : 'text-[#f6465d]'}>{o.side === 'buy' ? 'Achat' : 'Vente'}</td><td>{px(o.price)}</td><td>{o.qty}</td><td className="text-right font-sans"><button onClick={() => act('cancel', { id: o.id })} className="text-[#f0b90b] hover:underline">Annuler</button></td></tr>)}</tbody></table>)
            : <p className="py-4 text-center text-[#5e6673]">Aucun ordre ouvert.</p>)}
          {tab === 'hist' && acct && (acct.history.length ? (
            <table className="w-full min-w-[480px] text-[12px]"><thead><tr className="text-left text-[#848e9c]"><th className="pb-2 font-normal">Heure</th><th className="font-normal">Sens</th><th className="font-normal">Prix</th><th className="font-normal">Quantité</th><th className="font-normal">Origine</th></tr></thead>
              <tbody>{acct.history.slice(0, 50).map((f, i) => <tr key={i} className="font-mono"><td className="py-1">{hm(f.at)}</td><td className={f.side === 'buy' ? 'text-[#0ecb81]' : 'text-[#f6465d]'}>{f.side === 'buy' ? 'Achat' : 'Vente'}</td><td>{px(f.price)}</td><td>{f.qty}</td><td className="font-sans text-[#848e9c]">{f.reason}</td></tr>)}</tbody></table>)
            : <p className="py-4 text-center text-[#5e6673]">Aucune opération.</p>)}
          {tab === 'bot' && acct && (
            <div className="grid gap-3 lg:grid-cols-[1fr_340px]">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-[12px] text-[#848e9c]"><Bot className="h-4 w-4" />Exécuté sur le serveur à chaque bougie de 1 minute, même page fermée.
                  <span className={`ml-auto rounded-[3px] px-2 py-0.5 text-[11px] ${acct.bot?.on ? 'bg-[#0ecb81]/15 text-[#0ecb81]' : 'bg-[#2b3139] text-[#848e9c]'}`}>{acct.bot?.on ? '● EN MARCHE' : '○ ARRÊTÉ'}</span></div>
                <textarea aria-label="Code du robot (NovaScript)" spellCheck={false} value={src} onChange={(e) => setSrc(e.target.value)} rows={14}
                  className="w-full rounded-[4px] border border-[#2b3139] bg-[#0b0e11] p-3 font-mono text-[12px] leading-5 text-[#d1d4dc] outline-none focus:border-[#f0b90b]" />
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`mr-auto text-[12px] ${syntax ? 'text-[#f6465d]' : 'text-[#0ecb81]'}`}>{syntax || 'Compilation réussie'}</span>
                  <button onClick={() => setSrc(EXAMPLE_BOT)} className="rounded-[4px] border border-[#2b3139] px-3 py-1.5 text-[12px] text-[#848e9c] hover:text-[#eaecef]">Exemple</button>
                  <button disabled={!acct.bot?.on || busy} onClick={() => act('bot', { src: acct.bot!.src, on: false })} className="flex items-center gap-1 rounded-[4px] border border-[#2b3139] px-3 py-1.5 text-[12px] disabled:opacity-40"><Square className="h-3.5 w-3.5" />Arrêter</button>
                  <button disabled={!!syntax || busy} onClick={() => act('bot', { src, on: true })} className="flex items-center gap-1 rounded-[4px] bg-[#f0b90b] px-3 py-1.5 text-[12px] font-semibold text-[#0b0e11] disabled:opacity-40"><Play className="h-3.5 w-3.5" />Enregistrer et démarrer</button>
                </div>
              </div>
              <div className="space-y-2">
                <div className="text-[11px] uppercase tracking-wide text-[#848e9c]">Journal</div>
                <pre className="h-44 overflow-y-auto rounded-[4px] border border-[#1f2329] bg-[#0b0e11] p-2 font-mono text-[11px] leading-5 text-[#848e9c]">{acct.bot?.logs.join('\n') || '—'}</pre>
                <details className="text-[11px] text-[#848e9c]" open={!narrow}><summary className="cursor-pointer text-[#eaecef]">Référence NovaScript</summary>
                  <p className="mt-1 leading-5"><b className="text-[#eaecef]">Valeurs</b> close, open, high, low, volume, position, cash, equity, bar_index<br /><b className="text-[#eaecef]">Indicateurs</b> sma, ema, rsi, highest, lowest (source, longueur)<br /><b className="text-[#eaecef]">Signaux</b> crossover(a, b), crossunder(a, b) · abs, min, max, round<br /><b className="text-[#eaecef]">Ordres</b> buy(qté), sell(qté), sell_all(), log(valeur)<br /><b className="text-[#eaecef]">Logique</b> if / else (indentation), and, or, not · // commentaire</p></details>
              </div>
            </div>)}
          {tab === 'top' && (board?.rows.length ? (
            <table className="w-full min-w-[420px] text-[12px]"><thead><tr className="text-left text-[#848e9c]"><th className="pb-2 font-normal">#</th><th className="font-normal">Trader</th><th className="text-right font-normal">Valeur</th><th className="text-right font-normal">Performance</th><th className="text-right font-normal">Trades</th></tr></thead>
              <tbody>{board.rows.map((r) => (
                <tr key={r.address} className={r.address === kp.address ? 'bg-[#f0b90b]/[0.06]' : ''}>
                  <td className="py-1.5">{r.rank <= 3 ? <Trophy className={`h-3.5 w-3.5 ${['text-[#f0b90b]', 'text-[#c0c4cc]', 'text-[#c77b30]'][r.rank - 1]}`} aria-label={`${r.rank}e`} /> : r.rank}</td>
                  <td className="max-w-[160px] truncate">{r.name ? `@${r.name}` : `${r.address.slice(0, 10)}…`}{r.bot && <Bot className="ml-1 inline h-3 w-3 text-[#848e9c]" aria-label="robot" />}</td>
                  <td className="text-right font-mono">{n2(r.equity, 0)} €D</td>
                  <td className={`text-right font-mono ${r.pnlPct >= 0 ? 'text-[#0ecb81]' : 'text-[#f6465d]'}`}>{r.pnlPct >= 0 ? '+' : ''}{n2(r.pnlPct)} %</td>
                  <td className="text-right font-mono text-[#848e9c]">{r.trades}</td>
                </tr>))}</tbody></table>) : <p className="py-4 text-center text-[#5e6673]">Aucun trader pour l’instant.</p>)}
        </div>
      </div>
      {acct && <button onClick={() => confirm('Remettre votre compte démo à 10 000 € démo ? Positions et historique seront effacés.') && act('reset', {})} className="px-1 text-[11px] text-[#5e6673] underline">Réinitialiser le compte démo</button>}
    </div>
  );
}
