'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, Printer } from 'lucide-react';
import { useLive } from '@/lib/live';
import { useWallet } from '@/lib/wallet';
import { accountNumber, download, loadStatement, toCsv, useBeneficiaries, useHolder, type Operation } from '@/lib/bank';
import { BButton, BCard, BError, Money, bInput } from '@/components/bank';

const monthKey = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const monthName = (k: string) => new Date(`${k}-01T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

export default function Statements() {
  const me = useWallet().unlocked!.address;
  const { version } = useLive();
  const [ben] = useBeneficiaries();
  const [holder] = useHolder();
  const [ops, setOps] = useState<Operation[] | null>(null);
  const [err, setErr] = useState('');
  const [month, setMonth] = useState('');

  useEffect(() => {
    const names = new Map(ben.map((b) => [b.address, b.name]));
    loadStatement(me, names).then((r) => { setOps(r.ops); setErr(''); }).catch((e) => setErr(e.message));
  }, [me, ben, version]);

  const months = useMemo(() => [...new Set((ops ?? []).map((o) => monthKey(o.timestamp)))], [ops]);
  const current = month || months[0] || '';
  const list = (ops ?? []).filter((o) => monthKey(o.timestamp) === current);
  const credits = list.reduce((s, o) => (o.delta > 0n ? s + o.delta : s), 0n);
  const debits = list.reduce((s, o) => (o.delta < 0n ? s - o.delta : s), 0n);
  const closing = list[0]?.balanceAfter ?? null;
  const opening = list.length ? list[list.length - 1].balanceAfter! - list[list.length - 1].delta : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <h1 className="text-2xl font-bold">Relevés de compte</h1>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Mois" className={`${bInput.replace('w-full ', '')} w-auto py-2.5`} value={current} onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
          </select>
          <BButton variant="ghost" disabled={!list.length} onClick={() => download(`releve-novacoin-${current}.csv`, toCsv(list))}><Download className="h-4 w-4" />CSV</BButton>
          <BButton variant="ghost" disabled={!list.length} onClick={() => window.print()}><Printer className="h-4 w-4" />Imprimer / PDF</BButton>
        </div>
      </div>
      {err && <BError>{err}</BError>}

      <BCard>
        <div className="flex flex-wrap justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <div className="text-lg font-bold">Relevé de compte — {current ? monthName(current) : '…'}</div>
            <div className="text-sm text-neutral-400">{holder || 'Titulaire'} · Compte courant NVC</div>
            <div className="font-mono text-xs text-neutral-500">{accountNumber(me)}</div>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
            <span className="text-neutral-400">Solde initial</span><span className="text-right">{opening === null ? '—' : <Money units={opening} />}</span>
            <span className="text-neutral-400">Total crédits</span><span className="text-right text-emerald-400"><Money units={credits} /></span>
            <span className="text-neutral-400">Total débits</span><span className="text-right"><Money units={debits} /></span>
            <span className="font-semibold">Solde final</span><span className="text-right font-semibold">{closing === null ? '—' : <Money units={closing} />}</span>
          </div>
        </div>

        {ops === null ? <p className="py-10 text-center text-sm text-neutral-400">Chargement…</p> : !list.length ? <p className="py-10 text-center text-sm text-neutral-400">Aucune opération confirmée.</p> : (
          <div className="overflow-x-auto">
            <table className="mt-2 w-full min-w-[640px] text-sm">
              <thead><tr className="border-b border-white/10 text-left text-xs uppercase tracking-wide text-neutral-400">
                <th className="py-3 pr-3 font-medium">Date</th><th className="pr-3 font-medium">Libellé</th>
                <th className="pr-3 text-right font-medium">Débit</th><th className="pr-3 text-right font-medium">Crédit</th><th className="text-right font-medium">Solde</th>
              </tr></thead>
              <tbody className="divide-y divide-white/[0.06]">
                {list.map((o) => (
                  <tr key={o.hash}>
                    <td className="whitespace-nowrap py-3 pr-3 text-neutral-400">{new Date(o.timestamp).toLocaleDateString('fr-FR')}</td>
                    <td className="pr-3"><Link href={`/explorer/tx/${o.hash}`} className="hover:underline">{o.label}</Link></td>
                    <td className="whitespace-nowrap pr-3 text-right">{o.delta < 0n && <Money units={-o.delta} />}</td>
                    <td className="whitespace-nowrap pr-3 text-right text-emerald-400">{o.delta > 0n && <Money units={o.delta} />}</td>
                    <td className="whitespace-nowrap text-right font-medium">{o.balanceAfter !== null && <Money units={o.balanceAfter} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-4 text-xs text-neutral-500">Relevé établi à partir de la blockchain NovaCoin ; chaque opération est vérifiable dans l’explorateur via sa référence.</p>
      </BCard>
    </div>
  );
}
