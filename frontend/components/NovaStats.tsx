'use client';
import { useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Info } from 'lucide-react';
import { fr } from '@/lib/bank';
import { useApi } from '@/lib/api';
import { formatHashrate } from './ui';
import { BCard } from './bank';
import { eur, shopRate, type ShopInfo } from '@/lib/shop';

type Point = { t: number; transfers: number; volume: string; active: number; blocks: number; hashrate: number; supply: string };
interface Activity { price: null; priceNote: string; step: number; series: Point[] }

const UNIT = 100_000_000;
const METRICS = [
  { key: 'volume', label: 'Volume échangé', fmt: (v: number) => `${v.toLocaleString('fr-FR', { maximumFractionDigits: 8 })} NVC`, value: (p: Point) => Number(p.volume) / UNIT },
  { key: 'transfers', label: 'Virements', fmt: (v: number) => `${v} virement(s)`, value: (p: Point) => p.transfers },
  { key: 'active', label: 'Comptes actifs', fmt: (v: number) => `${v} compte(s)`, value: (p: Point) => p.active },
  { key: 'hashrate', label: 'Puissance du réseau', fmt: (v: number) => formatHashrate(v), value: (p: Point) => p.hashrate },
  { key: 'blocks', label: 'Blocs minés', fmt: (v: number) => `${v} bloc(s)`, value: (p: Point) => p.blocks },
  { key: 'supply', label: 'NVC en circulation', fmt: (v: number) => `${v.toLocaleString('fr-FR')} NVC`, value: (p: Point) => Number(p.supply) / UNIT },
] as const;
type Key = (typeof METRICS)[number]['key'];
const RANGES = [['24h', '24 h'], ['7d', '7 j'], ['30d', '30 j'], ['90d', '90 j']] as const;

const compact = (v: number) => Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 }).format(v);

/**
 * Activité réelle de NovaCoin, calculée depuis la blockchain. Aucun prix n'est affiché tant que NVC
 * n'est coté nulle part : sans échanges, un prix serait inventé.
 */
export function NovaStats() {
  const [range, setRange] = useState<(typeof RANGES)[number][0]>('24h');
  const [chosen, setChosen] = useState<Key | null>(null);
  const { data, error } = useApi<Activity>(`/stats/activity?range=${range}`);
  const shop = useApi<ShopInfo>('/shop');
  const rate = shop.data?.enabled ? shopRate(shop.data.items) : null;
  const series = data?.series ?? [];
  const hasVolume = series.some((p) => p.volume !== '0');
  // sans virement sur la période, on montre d'abord une donnée réelle qui bouge : la puissance du réseau
  const metric = chosen ?? (hasVolume ? 'volume' : 'hashrate');
  const m = METRICS.find((x) => x.key === metric)!;
  const points = series.map((p) => ({ t: p.t, v: m.value(p) }));
  const allZero = points.length > 0 && points.every((p) => p.v === 0);
  const total = series.reduce((s, p) => s + BigInt(p.volume), 0n);
  const hourly = data?.step === 3_600_000;
  const label = (t: number) => new Date(t).toLocaleString('fr-FR', hourly ? { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <BCard>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold">Le NVC en chiffres</h2>
          <p className="text-xs text-neutral-400">Données réelles de la blockchain, mises à jour à chaque bloc et vérifiables dans l’explorateur.</p>
        </div>
        <div className="flex gap-1 rounded-full bg-white/[0.06] p-1 text-sm" role="group" aria-label="Période">
          {RANGES.map(([k, l]) => (
            <button key={k} onClick={() => setRange(k)} aria-pressed={range === k}
              className={`rounded-full px-3 py-1.5 font-medium ${range === k ? 'bg-white text-black' : 'text-neutral-400 hover:text-white'}`}>{l}</button>
          ))}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-amber-400/25 bg-amber-400/[0.07] p-3 col-span-2">
          <div className="text-xs text-amber-200">Prix de marché de 1 NVC</div>
          <div className="text-lg font-bold text-amber-200">Non coté</div>
          {rate && (
            <div className="mt-1 text-sm text-amber-200">
              <a href="/nft" className="font-semibold underline">En boutique NFT</a> : 1 NVC = {rate.min === rate.max ? eur(Math.round(rate.min * 100)) : `${eur(Math.round(rate.min * 100))} à ${eur(Math.round(rate.max * 100))}`} d’achats
            </div>
          )}
          <div className="mt-1 flex gap-1 text-xs text-amber-200"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{rate ? 'Valeur d’usage dans la boutique, pas un cours : les NVC ne s’échangent pas contre des euros.' : data?.priceNote ?? 'Aucun marché n’échange encore le NVC.'}</div>
        </div>
        <Mini label="Puissance actuelle" value={series.length ? formatHashrate(series.at(-1)!.hashrate) : '—'} hint="sécurité du réseau" />
        <Mini label="Volume échangé" value={`${fr(total, 2)} NVC`} hint={`sur ${RANGES.find((r) => r[0] === range)![1]}`} />
        <Mini label="NVC en circulation" value={series.length ? fr(series.at(-1)!.supply, 0) : '—'} hint="sur 21 000 000 maximum" />
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Indicateur">
        {METRICS.map((x) => (
          <button key={x.key} role="tab" aria-selected={metric === x.key} onClick={() => setChosen(x.key)}
            className={`rounded-full border px-3 py-1.5 text-sm font-medium ${metric === x.key ? 'border-white bg-white text-black' : 'border-white/10 text-neutral-300 hover:bg-white/5'}`}>{x.label}</button>
        ))}
      </div>

      <div className="relative mt-4 h-60">
        {error ? <p className="py-16 text-center text-sm text-rose-400">{error}</p> : (
          <ResponsiveContainer>
            <AreaChart data={points} margin={{ left: 0, right: 8, top: 8 }}>
              <defs><linearGradient id="nvs" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ffffff" stopOpacity={0.18} /><stop offset="100%" stopColor="#ffffff" stopOpacity={0} /></linearGradient></defs>
              <CartesianGrid stroke="rgba(255,255,255,.06)" vertical={false} />
              <XAxis dataKey="t" tickFormatter={(t: number) => hourly ? `${new Date(t).getHours()}h` : new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })} stroke="#737373" fontSize={11} tickLine={false} minTickGap={24} />
              <YAxis stroke="#737373" fontSize={11} tickLine={false} width={52} tickFormatter={compact} domain={metric === 'supply' ? ['dataMin', 'dataMax'] : [0, 'auto']} />
              <Tooltip labelFormatter={(t) => label(Number(t))} formatter={(v) => [m.fmt(Number(v)), m.label]} contentStyle={{ background: '#1a1a1a', borderRadius: 14, border: '1px solid rgba(255,255,255,.1)', color: '#fff', fontSize: 12 }} />
              <Area type="monotone" dataKey="v" stroke="#ffffff" strokeWidth={2} fill="url(#nvs)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        )}
        {allZero && (
          <p className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-sm text-neutral-400">
            {metric === 'volume' || metric === 'transfers' ? 'Aucun virement sur cette période : la courbe monte dès le premier.' : 'Aucune activité sur cette période.'}
          </p>
        )}
      </div>
    </BCard>
  );
}

const Mini = ({ label, value, hint }: { label: string; value: string; hint: string }) => (
  <div className="rounded-2xl border border-white/10 p-3">
    <div className="text-xs text-neutral-400">{label}</div>
    <div className="truncate text-lg font-bold tabular-nums">{value}</div>
    <div className="text-xs text-neutral-400">{hint}</div>
  </div>
);
