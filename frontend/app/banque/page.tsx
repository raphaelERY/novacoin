'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDownLeft, ArrowUpRight, Clock, Ellipsis, FileText, Lock, Nfc, Pickaxe, ShoppingBag, Users } from 'lucide-react';
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApi, type AddressInfo } from '@/lib/api';
import { useLive } from '@/lib/live';
import { useWallet } from '@/lib/wallet';
import { delta, describe, fr, loadStatement, useBeneficiaries, useHolder, type Operation } from '@/lib/bank';
import { BCard, Money } from '@/components/bank';
import { NovaStats } from '@/components/NovaStats';
import { MinerStats } from '@/components/MinerStats';
import { BurnCounter } from '@/components/BurnCounter';
import { InstallApp } from '@/components/InstallApp';

const DAY = 86_400_000;
const RANGES = { '1J': [DAY, 'aujourd’hui'], '1S': [7 * DAY, 'cette semaine'], '1M': [30 * DAY, 'ce mois-ci'], '1A': [365 * DAY, 'cette année'] } as const;
type Range = keyof typeof RANGES;
const nvc = (u: bigint) => Number(u) / 1e8;
const fade = (i: number) => ({ initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { delay: i * 0.06, duration: 0.45 } });

/**
 * Courbe du solde sur la période : solde juste avant la période, puis le solde après chaque opération confirmée
 * (balanceAfter reconstruit par loadStatement), puis le solde actuel.
 */
function series(ops: Operation[], balance: bigint, span: number) {
  const now = Date.now(), from = now - span, asc = [...ops].reverse();
  const before = asc.filter((o) => o.timestamp < from).at(-1);
  const start = before?.balanceAfter ?? 0n;
  const pts = [{ t: from, v: start }, ...asc.filter((o) => o.timestamp >= from).map((o) => ({ t: o.timestamp, v: o.balanceAfter ?? 0n })), { t: now, v: balance }];
  return { start, points: pts.map((p) => ({ t: p.t, v: nvc(p.v) })) };
}

function Variation({ start, end, label }: { start: bigint; end: bigint; label: string }) {
  const d = end - start;
  if (d === 0n) return <p className="mt-2 text-sm text-neutral-500">Stable {label}</p>;
  const pct = start > 0n ? ` (${d > 0n ? '+' : ''}${(Number((d * 10_000n) / start) / 100).toLocaleString('fr-FR')} %)` : '';
  return <p className={`mt-2 text-sm font-medium ${d > 0n ? 'text-emerald-400' : 'text-rose-400'}`}>{d > 0n ? '+' : '−'}{fr(d > 0n ? d : -d, 2)} NVC{pct} {label}</p>;
}

function NovaCard({ address, holder }: { address: string; holder: string }) {
  const last4 = address.slice(-4).toUpperCase();
  return (
    <div role="img" aria-label={`Carte visuelle du compte se terminant par ${last4}. Décorative : ce n’est pas une carte de paiement.`}
      className="relative aspect-[1.586] w-full overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-[#222] via-[#121212] to-[#050505] p-6 shadow-[0_30px_60px_-20px_rgba(0,0,0,.8)]">
      <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-white/[0.04] blur-2xl" />
      <div className="flex items-start justify-between">
        <span className="font-serif text-lg font-light tracking-[0.4em] text-white/90" style={{ fontFamily: 'Didot, "Bodoni 72", Georgia, serif' }}>NOVA</span>
        <Nfc className="h-6 w-6 text-white/60" aria-hidden />
      </div>
      <div className="mt-[9%] h-9 w-12 rounded-md bg-gradient-to-br from-amber-100 via-yellow-500 to-amber-700 p-1.5 shadow-inner" aria-hidden>
        <div className="grid h-full grid-cols-3 gap-[2px] opacity-40">{Array.from({ length: 6 }, (_, i) => <span key={i} className="rounded-[1px] border border-amber-900/60" />)}</div>
      </div>
      <div className="absolute inset-x-6 bottom-5 flex items-end justify-between">
        <div>
          <div className="font-mono text-lg tracking-[0.2em] text-white/90">•••• {last4}</div>
          <div className="mt-1 text-[11px] uppercase tracking-[0.2em] text-white/40">{holder || 'Compte courant NVC'}</div>
        </div>
        <span className="text-[11px] font-semibold tracking-[0.3em] text-white/60">NOVA CARD</span>
      </div>
    </div>
  );
}

export default function Accounts() {
  const me = useWallet().unlocked!.address;
  const { version } = useLive();
  const { data, error } = useApi<AddressInfo>(`/address/${me}?limit=6`);
  const [ben] = useBeneficiaries();
  const [holder] = useHolder();
  const [range, setRange] = useState<Range>('1S');
  const [ops, setOps] = useState<Operation[] | null>(null);
  const [more, setMore] = useState(false);
  const names = useMemo(() => new Map(ben.map((b) => [b.address, b.name])), [ben]);
  useEffect(() => { loadStatement(me, names).then((r) => setOps(r.ops)).catch(() => setOps([])); }, [me, names, version]);

  const balance = data ? BigInt(data.balance) : 0n;
  const [span, label] = RANGES[range];
  const chart = ops && data ? series(ops, balance, span) : null;
  const recent = [...(data?.pending ?? []), ...(data?.transactions ?? [])].slice(0, 6);

  return (
    <div className="mx-auto max-w-xl space-y-8">
      {error && <BCard className="text-sm text-rose-300">{error}</BCard>}

      <motion.section {...fade(0)} className="text-center">
        <p className="text-sm text-neutral-400">Solde total</p>
        <p className="mt-1 text-[clamp(2.2rem,10vw,3.4rem)] font-light leading-tight tracking-tight tabular-nums">
          {data ? <>{fr(balance, 2)}<span className="ml-2 text-[0.45em] text-neutral-400">NVC</span></> : '…'}
        </p>
        {chart && <Variation start={chart.start} end={balance} label={label} />}
        {data && (data.locked !== '0' || data.pendingIn !== '0' || data.spendable !== data.balance) && (
          <p className="mt-2 flex flex-wrap items-center justify-center gap-x-3 text-xs text-neutral-500">
            <span>Disponible <Money units={data.spendable} /></span>
            {data.pendingIn !== '0' && <span className="flex items-center gap-1"><Clock className="h-3 w-3" />À venir <Money units={data.pendingIn} sign /></span>}
            {data.locked !== '0' && <span className="flex items-center gap-1"><Lock className="h-3 w-3" />Bloqué <Money units={data.locked} /></span>}
          </p>
        )}
      </motion.section>

      <motion.section {...fade(1)} aria-label="Évolution du solde">
        <div className="h-44">
          {chart ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart.points} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
                <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} hide />
                <YAxis domain={['auto', 'auto']} hide />
                <Tooltip cursor={{ stroke: 'rgba(255,255,255,.2)' }} contentStyle={{ background: '#1a1a1a', border: '1px solid rgba(255,255,255,.1)', borderRadius: 14, color: '#fff' }}
                  labelFormatter={(t) => new Date(Number(t)).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  formatter={(v) => [`${Number(v).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} NVC`, 'Solde']} />
                <Line type="stepAfter" dataKey="v" stroke="#fff" strokeWidth={1.6} dot={false} isAnimationActive />
              </LineChart>
            </ResponsiveContainer>
          ) : <div className="h-full animate-pulse rounded-3xl bg-white/[0.03]" />}
        </div>
        <div role="tablist" aria-label="Période" className="mt-3 flex justify-center gap-2">
          {(Object.keys(RANGES) as Range[]).map((r) => (
            <button key={r} role="tab" aria-selected={r === range} onClick={() => setRange(r)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${r === range ? 'bg-white text-black' : 'text-neutral-500 hover:text-white'}`}>{r}</button>
          ))}
        </div>
      </motion.section>

      <motion.section {...fade(2)}><NovaCard address={me} holder={holder} /></motion.section>

      <InstallApp className="rounded-3xl border border-white/[0.07] bg-[#1a1a1a] p-5 sm:hidden" />

      <motion.section {...fade(3)}>
        <h2 className="mb-4 text-sm font-medium text-neutral-400">Actions rapides</h2>
        <div className="flex justify-around gap-2">
          {[{ href: '/banque/virement', icon: ArrowUpRight, l: 'Envoyer' }, { href: '/banque/rib', icon: ArrowDownLeft, l: 'Recevoir' }, { href: '/nft', icon: ShoppingBag, l: 'Payer' }].map((a) => (
            <Link key={a.l} href={a.href} className={`group flex ${a.href === '/nft' ? 'web-only' : ''} flex-col items-center gap-2 text-xs text-neutral-300`}>
              <span className="grid h-14 w-14 place-items-center rounded-full bg-[#1a1a1a] ring-1 ring-white/10 transition group-hover:bg-white group-hover:text-black"><a.icon className="h-5 w-5" /></span>{a.l}
            </Link>
          ))}
          <button onClick={() => setMore(!more)} aria-expanded={more} className="group flex flex-col items-center gap-2 text-xs text-neutral-300">
            <span className={`grid h-14 w-14 place-items-center rounded-full ring-1 ring-white/10 transition ${more ? 'bg-white text-black' : 'bg-[#1a1a1a] group-hover:bg-white group-hover:text-black'}`}><Ellipsis className="h-5 w-5" /></span>Plus
          </button>
        </div>
        <AnimatePresence>
          {more && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Link href="/banque/releves" className="flex items-center gap-2 rounded-2xl bg-[#1a1a1a] px-4 py-3 text-sm ring-1 ring-white/10 hover:bg-white/10"><FileText className="h-4 w-4" />Relevés</Link>
                <Link href="/banque/beneficiaires" className="flex items-center gap-2 rounded-2xl bg-[#1a1a1a] px-4 py-3 text-sm ring-1 ring-white/10 hover:bg-white/10"><Users className="h-4 w-4" />Bénéficiaires</Link>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.section>

      <motion.section {...fade(4)}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium text-neutral-400">Activité récente</h2>
          <Link href="/banque/releves" className="text-sm text-white hover:underline">Voir tout</Link>
        </div>
        <BCard className="p-1">
          {recent.length === 0 ? <p className="px-4 py-10 text-center text-sm text-neutral-500">Aucune opération pour le moment.</p> : (
            <ul className="divide-y divide-white/[0.05]">
              {recent.map((t) => {
                const d = delta(t, me);
                const { label: l } = describe(t, me, names);
                const Icon = t.from === 'COINBASE' ? Pickaxe : d < 0n ? ArrowUpRight : ArrowDownLeft;
                return (
                  <li key={t.hash}>
                    <Link href={`/explorer/tx/${t.hash}`} className="flex items-center gap-3 rounded-2xl px-4 py-3.5 hover:bg-white/[0.04]">
                      <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${d < 0n ? 'bg-white/[0.06] text-neutral-300' : 'bg-emerald-500/10 text-emerald-400'}`}><Icon className="h-4 w-4" /></div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm">{l}</div>
                        <div className="flex items-center gap-1 text-xs text-neutral-500">
                          {t.status === 'pending' ? <><Clock className="h-3 w-3" />En cours</> : new Date(t.timestamp).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </div>
                      </div>
                      <Money units={d} sign className={`shrink-0 text-sm font-medium ${d < 0n ? 'text-white' : 'text-emerald-400'}`} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </BCard>
      </motion.section>

      <motion.section {...fade(5)}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium text-neutral-400">Mon minage</h2>
          <Link href="/mining" className="web-only text-sm text-white hover:underline">Télécharger le mineur</Link>
        </div>
        <BCard><MinerStats address={me} compact /></BCard>
      </motion.section>

      <motion.section {...fade(6)} aria-label="NVC brûlés"><BurnCounter /></motion.section>

      <motion.section {...fade(7)} aria-label="Le NVC en chiffres"><NovaStats /></motion.section>
    </div>
  );
}
