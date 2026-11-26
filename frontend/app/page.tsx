'use client';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Activity, ArrowDownToLine, Blocks, Clock, Coins, Gauge, Layers, Pickaxe, Send, Users } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatAmount } from '@nova/shared';
import { useApi, type AddressInfo, type BlockSummary, type Stats, type TxView } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { Amount, Card, CopyButton, ErrorBox, HashLink, Stat, formatHashrate, formatNumber, short, timeAgo } from '@/components/ui';
import { TxList } from '@/components/TxList';

const tooltip = { contentStyle: { background: '#0a0e1c', border: '1px solid rgba(255,255,255,.08)', borderRadius: 12, fontSize: 12 } };

export default function Dashboard() {
  const { address } = useWallet();
  const stats = useApi<Stats>('/stats?blocks=60');
  const me = useApi<AddressInfo>(address ? `/address/${address}?limit=6` : null);
  const blocks = useApi<{ blocks: BlockSummary[] }>('/blocks?limit=6');
  const txs = useApi<{ transactions: TxView[] }>('/transactions?limit=6');
  const s = stats.data;

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-nova-violet/30 via-indigo-600/20 to-nova-blue/30 p-6 sm:p-8">
        <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-nova-violet/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-nova-blue/30 blur-3xl" />
        <div className="relative">
          <div className="text-sm text-slate-300">Solde total</div>
          {address ? (
            <>
              <div className="mt-1 text-4xl font-bold tracking-tight sm:text-5xl">{me.data ? formatAmount(me.data.balance) : '—'} <span className="text-2xl text-slate-300">NVC</span></div>
              {me.data && me.data.balance !== me.data.spendable && <div className="mt-1 text-sm text-slate-300">Disponible : {formatAmount(me.data.spendable)} NVC</div>}
              {me.data && me.data.pendingIn !== '0' && <div className="text-sm text-emerald-300">+{formatAmount(me.data.pendingIn)} NVC en attente</div>}
              <div className="mt-3 flex items-center gap-1 font-mono text-xs text-slate-300">{short(address, 12)}<CopyButton text={address} /></div>
            </>
          ) : (
            <div className="mt-2 text-slate-200">Aucun wallet. <Link href="/wallet" className="font-semibold text-white underline">Créez-en un</Link> pour commencer.</div>
          )}
          <div className="mt-6 flex flex-wrap gap-2">
            {[{ href: '/send', icon: Send, l: 'Envoyer' }, { href: '/receive', icon: ArrowDownToLine, l: 'Recevoir' }, { href: '/mining', icon: Pickaxe, l: 'Miner' }].map((a) => (
              <Link key={a.href} href={a.href} className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2.5 text-sm font-semibold backdrop-blur transition hover:bg-white/20">
                <a.icon className="h-4 w-4" />{a.l}
              </Link>
            ))}
          </div>
        </div>
      </motion.div>

      {stats.error && <ErrorBox>{stats.error}</ErrorBox>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat icon={<Layers className="h-3.5 w-3.5" />} label="Hauteur" value={s ? formatNumber(s.height) : '—'} />
        <Stat icon={<Gauge className="h-3.5 w-3.5" />} label="Difficulté" value={s ? formatNumber(s.difficulty) : '—'} />
        <Stat icon={<Activity className="h-3.5 w-3.5" />} label="Hashrate réseau" value={s ? formatHashrate(s.networkHashrate) : '—'} hint="estimé" />
        <Stat icon={<Clock className="h-3.5 w-3.5" />} label="Temps moyen / bloc" value={s?.avgBlockTime != null ? `${s.avgBlockTime.toFixed(1)} s` : '—'} />
        <Stat icon={<Coins className="h-3.5 w-3.5" />} label="Masse émise" value={s ? `${formatAmount(s.supply, 0)} NVC` : '—'} />
        <Stat icon={<Blocks className="h-3.5 w-3.5" />} label="Mempool" value={s ? `${s.mempool} tx` : '—'} />
        <Stat icon={<Users className="h-3.5 w-3.5" />} label="Comptes" value={s ? formatNumber(s.accounts) : '—'} />
        <Stat icon={<Users className="h-3.5 w-3.5" />} label="Pairs P2P" value={s ? s.peers : '—'} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card delay={0.05}>
          <h3 className="mb-4 text-sm font-semibold text-slate-300">Temps de bloc (s)</h3>
          <div className="h-52">
            {s && s.series.length > 1 ? (
              <ResponsiveContainer>
                <AreaChart data={s.series.filter((p) => p.blockTime !== null)}>
                  <defs><linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.5} /><stop offset="100%" stopColor="#8b5cf6" stopOpacity={0} /></linearGradient></defs>
                  <CartesianGrid stroke="rgba(255,255,255,.04)" vertical={false} />
                  <XAxis dataKey="height" stroke="#475569" fontSize={11} tickLine={false} />
                  <YAxis stroke="#475569" fontSize={11} tickLine={false} width={40} />
                  <Tooltip {...tooltip} />
                  <Area type="monotone" dataKey="blockTime" name="secondes" stroke="#8b5cf6" strokeWidth={2} fill="url(#g1)" />
                </AreaChart>
              </ResponsiveContainer>
            ) : <div className="grid h-full place-items-center text-sm text-slate-500">Minez quelques blocs pour voir les statistiques</div>}
          </div>
        </Card>
        <Card delay={0.1}>
          <h3 className="mb-4 text-sm font-semibold text-slate-300">Difficulté</h3>
          <div className="h-52">
            {s && s.series.length > 0 ? (
              <ResponsiveContainer>
                <BarChart data={s.series}>
                  <defs><linearGradient id="g2" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#3b82f6" /><stop offset="100%" stopColor="#8b5cf6" stopOpacity={0.4} /></linearGradient></defs>
                  <CartesianGrid stroke="rgba(255,255,255,.04)" vertical={false} />
                  <XAxis dataKey="height" stroke="#475569" fontSize={11} tickLine={false} />
                  <YAxis stroke="#475569" fontSize={11} tickLine={false} width={60} tickFormatter={(v) => Intl.NumberFormat('fr', { notation: 'compact' }).format(v)} />
                  <Tooltip {...tooltip} cursor={{ fill: 'rgba(255,255,255,.03)' }} />
                  <Bar dataKey="difficulty" name="difficulté" fill="url(#g2)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : <div className="grid h-full place-items-center text-sm text-slate-500">Aucun bloc miné</div>}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card delay={0.15}>
          <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold text-slate-300">{address ? 'Mes dernières transactions' : 'Dernières transactions'}</h3><Link href={address ? '/wallet' : '/explorer'} className="text-xs text-violet-300 hover:underline">Tout voir</Link></div>
          {address
            ? <TxList txs={[...(me.data?.pending ?? []), ...(me.data?.transactions ?? [])].slice(0, 6)} me={address} empty="Aucune transaction pour ce wallet" />
            : <TxList txs={txs.data?.transactions ?? []} />}
        </Card>
        <Card delay={0.2}>
          <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold text-slate-300">Derniers blocs</h3><Link href="/explorer" className="text-xs text-violet-300 hover:underline">Explorer</Link></div>
          <ul className="divide-y divide-white/5">
            {blocks.data?.blocks.map((b) => (
              <li key={b.hash} className="flex items-center gap-3 py-3">
                <Link href={`/explorer/block/${b.height}`} className="grid h-9 w-14 shrink-0 place-items-center rounded-xl bg-nova-blue/10 text-sm font-semibold text-blue-300 hover:bg-nova-blue/20">#{b.height}</Link>
                <div className="min-w-0 flex-1 text-xs"><HashLink href={`/explorer/block/${b.height}`} hash={b.hash} /><div className="text-slate-500">{b.txCount} tx · {timeAgo(b.timestamp)}</div></div>
                <Amount units={b.reward} className="text-sm" />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
