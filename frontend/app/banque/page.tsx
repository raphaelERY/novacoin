'use client';
import Link from 'next/link';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Clock, CreditCard, FileText, Lock, Pickaxe } from 'lucide-react';
import { useApi, type AddressInfo } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { accountNumber, delta, describe, useBeneficiaries, useHolder } from '@/lib/bank';
import { BCard, Money } from '@/components/bank';
import { NovaStats } from '@/components/NovaStats';

export default function Accounts() {
  const me = useWallet().unlocked!.address;
  const { data, error } = useApi<AddressInfo>(`/address/${me}?limit=8`);
  const [ben] = useBeneficiaries();
  const [holder] = useHolder();
  const names = new Map(ben.map((b) => [b.address, b.name]));
  const ops = [...(data?.pending ?? []), ...(data?.transactions ?? [])];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Bonjour{holder ? ` ${holder}` : ''}</h1>
      {error && <BCard className="text-sm text-rose-700">{error}</BCard>}

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1e2a5a] via-[#2b2f7a] to-violet-700 p-6 text-white shadow-lg">
          <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10" />
          <div className="relative">
            <div className="text-sm text-white/70">Compte courant NVC</div>
            <div className="mt-1 font-mono text-xs tracking-wider text-white/60">{accountNumber(me)}</div>
            <div className="mt-5 text-sm text-white/70">Solde</div>
            <div className="text-4xl font-bold tracking-tight">{data ? <Money units={data.balance} /> : '…'}</div>
            {data && (
              <div className="mt-4 grid gap-1 text-sm sm:grid-cols-2">
                <div><span className="text-white/60">Disponible : </span><Money units={data.spendable} className="font-semibold" /></div>
                {data.pendingIn !== '0' && <div><span className="text-white/60">À venir : </span><Money units={data.pendingIn} sign className="font-semibold" /></div>}
                {data.locked !== '0' && <div className="flex items-center gap-1 sm:col-span-2"><Lock className="h-3.5 w-3.5 text-white/60" /><span className="text-white/60">Bloqué (libération progressive) : </span><Money units={data.locked} /></div>}
              </div>
            )}
          </div>
        </div>

        <BCard>
          <h2 className="mb-3 font-semibold">Opérations courantes</h2>
          <div className="grid grid-cols-2 gap-3">
            {[{ href: '/banque/virement', icon: ArrowLeftRight, l: 'Faire un virement' }, { href: '/banque/rib', icon: CreditCard, l: 'Mon RIB / Recevoir' },
              { href: '/banque/beneficiaires', icon: ArrowUpRight, l: 'Bénéficiaires' }, { href: '/banque/releves', icon: FileText, l: 'Relevés de compte' }].map((a) => (
              <Link key={a.href} href={a.href} className="flex flex-col items-start gap-2 rounded-xl border border-slate-200 p-3 text-sm font-medium transition hover:border-[#1e2a5a]/40 hover:bg-slate-50">
                <a.icon className="h-5 w-5 text-[#1e2a5a]" />{a.l}
              </Link>
            ))}
          </div>
        </BCard>
      </div>

      <NovaStats />

      <BCard className="p-0">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="font-semibold">Dernières opérations</h2>
          <Link href="/banque/releves" className="text-sm font-medium text-[#1e2a5a] hover:underline">Tout voir</Link>
        </div>
        {ops.length === 0 ? <p className="px-5 py-10 text-center text-sm text-slate-500">Aucune opération pour le moment.</p> : (
          <ul className="divide-y divide-slate-100">
            {ops.map((t) => {
              const d = delta(t, me);
              const { label } = describe(t, me, names);
              const Icon = t.from === 'COINBASE' ? Pickaxe : d < 0n ? ArrowUpRight : ArrowDownLeft;
              return (
                <li key={t.hash}>
                  <Link href={`/explorer/tx/${t.hash}`} className="flex items-center gap-3 px-5 py-3.5 hover:bg-slate-50">
                    <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${d < 0n ? 'bg-slate-100 text-slate-600' : 'bg-emerald-50 text-emerald-600'}`}><Icon className="h-4 w-4" /></div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{label}</div>
                      <div className="flex items-center gap-1 text-xs text-slate-500">
                        {t.status === 'pending' ? <><Clock className="h-3 w-3" />En cours de traitement</> : new Date(t.timestamp).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })}
                      </div>
                    </div>
                    <Money units={d} sign className={`text-sm font-semibold ${d < 0n ? 'text-slate-900' : 'text-emerald-600'}`} />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </BCard>
    </div>
  );
}
