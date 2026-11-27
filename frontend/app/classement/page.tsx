'use client';
import Link from 'next/link';
import { useApi } from '@/lib/api';
import { fr } from '@/lib/bank';
import { Card, PageHeader } from '@/components/ui';

interface RichList { holders: number; minted: string; top: { rank: number; address: string; balance: string; share: number; name: string | null; label: string | null }[] }
interface Supply { max: string; minted: string; burned: string; locked: string; circulating: string }
const n = (s: string) => Number(s).toLocaleString('fr-FR', { maximumFractionDigits: 2 });

export default function RichListPage() {
  const { data } = useApi<RichList>('/richlist?limit=100');
  const sup = useApi<Supply>('/supply').data;
  return (
    <div className="space-y-5">
      <PageHeader title="Classement des détenteurs" subtitle="Les 100 plus gros soldes, lus en direct dans la blockchain" />
      {sup && (
        <div className="grid gap-4 sm:grid-cols-4">
          {[['En circulation', sup.circulating, 'créés − verrouillés − brûlés'], ['Créés à ce jour', sup.minted, 'bloc genèse + récompenses'], ['Verrouillés (fondateur)', sup.locked, 'libérés 1 M tous les 30 jours'], ['Offre maximale', sup.max, 'jamais plus']].map(([k, v, h]) => (
            <Card key={k}><div className="text-xs text-slate-400">{k}</div><div className="mt-1 text-xl font-bold tabular-nums">{n(v)} NVC</div><div className="text-xs text-slate-500">{h}</div></Card>
          ))}
        </div>
      )}
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[560px] text-sm">
          <thead><tr className="border-b border-white/10 text-left text-xs uppercase tracking-wide text-slate-400"><th className="px-4 py-3">Rang</th><th className="px-4">Compte</th><th className="px-4 text-right">Solde</th><th className="px-4 text-right">Part des NVC créés</th></tr></thead>
          <tbody>
            {data?.top.map((h) => (
              <tr key={h.address} className="border-b border-white/5">
                <td className="px-4 py-2.5 text-slate-400">{h.rank}</td>
                <td className="px-4">
                  <Link href={`/explorer/address/${h.address}`} className="font-mono text-xs hover:underline">{h.address.slice(0, 14)}…{h.address.slice(-6)}</Link>
                  {(h.name || h.label) && <span className="ml-2 text-xs text-violet-300">{h.name ? `@${h.name}` : ''}{h.name && h.label ? ' · ' : ''}{h.label ?? ''}</span>}
                </td>
                <td className="px-4 text-right tabular-nums">{fr(h.balance, 2)} NVC</td>
                <td className="px-4 text-right tabular-nums">{h.share.toLocaleString('fr-FR')} %</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && <p className="px-4 py-3 text-xs text-slate-500">{data.holders.toLocaleString('fr-FR')} comptes détiennent des NVC.</p>}
      </Card>
      <p className="text-xs text-slate-500">
        Adresses standard pour les sites de classement : <a className="underline" href="/api/supply/total">/api/supply/total</a> · <a className="underline" href="/api/supply/circulating">/api/supply/circulating</a> · <a className="underline" href="/api/supply">/api/supply</a> (détail)
      </p>
    </div>
  );
}
