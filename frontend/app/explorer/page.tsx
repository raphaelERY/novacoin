'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { api, useApi, type BlockSummary, type TxView } from '@/lib/api';
import { TxList } from '@/components/TxList';
import { AddressLink, Amount, Button, Card, ErrorBox, HashLink, PageHeader, formatNumber, timeAgo } from '@/components/ui';

const PAGE = 15;

export default function ExplorerPage() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [page, setPage] = useState(0);
  const blocks = useApi<{ total: number; blocks: BlockSummary[] }>(`/blocks?limit=${PAGE}&offset=${page * PAGE}`);
  const mempool = useApi<{ transactions: TxView[] }>('/mempool');
  const txs = useApi<{ transactions: TxView[] }>('/transactions?limit=10&coinbase=false');
  const pages = Math.ceil((blocks.data?.total ?? 0) / PAGE);

  const search = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    try {
      const r = await api<{ type: string; id: string }>(`/search/${encodeURIComponent(q.trim())}`);
      router.push(`/explorer/${r.type}/${r.id}`);
    } catch (x) { setErr((x as Error).message); }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Explorateur" subtitle="Blocs, transactions et adresses de la chaîne NovaCoin" action={<Link href="/classement" className="text-sm text-violet-300 hover:underline">Classement des détenteurs →</Link>} />
      <form onSubmit={search} className="flex gap-2">
        <div className="relative flex-1"><Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input className="input pl-10" placeholder="Hauteur, hash de bloc, hash de transaction ou adresse" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Button disabled={!q.trim()}>Rechercher</Button>
      </form>
      {err && <ErrorBox>{err}</ErrorBox>}

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-300">Blocs <span className="text-slate-500">({formatNumber(blocks.data?.total ?? 0)})</span></h3>
          <div className="flex items-center gap-1 text-xs text-slate-400">
            <button aria-label="Page précédente" className="rounded-lg p-1.5 hover:bg-white/10 disabled:opacity-30" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /></button>
            {page + 1} / {Math.max(1, pages)}
            <button aria-label="Page suivante" className="rounded-lg p-1.5 hover:bg-white/10 disabled:opacity-30" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" /></button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-slate-500"><tr><th className="pb-2">Hauteur</th><th>Hash</th><th>Mineur</th><th>Tx</th><th>Difficulté</th><th className="text-right">Récompense</th><th className="text-right">Âge</th></tr></thead>
            <tbody className="divide-y divide-white/5">
              {blocks.data?.blocks.map((b) => (
                <tr key={b.hash} className="hover:bg-white/[0.02]">
                  <td className="py-2.5"><Link href={`/explorer/block/${b.height}`} className="font-semibold text-blue-300 hover:underline">#{b.height}</Link></td>
                  <td><HashLink href={`/explorer/block/${b.height}`} hash={b.hash} n={6} /></td>
                  <td><AddressLink address={b.miner} n={5} /></td>
                  <td>{b.txCount}</td>
                  <td>{formatNumber(b.difficulty)}</td>
                  <td className="text-right"><Amount units={b.reward} /></td>
                  <td className="text-right text-slate-400">{timeAgo(b.timestamp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card><h3 className="mb-2 text-sm font-semibold text-slate-300">Mempool <span className="text-slate-500">({mempool.data?.transactions.length ?? 0})</span></h3>
          <TxList txs={(mempool.data?.transactions ?? []).map((t) => ({ ...t, status: 'pending' as const }))} empty="Mempool vide" /></Card>
        <Card><h3 className="mb-2 text-sm font-semibold text-slate-300">Derniers transferts confirmés</h3>
          <TxList txs={txs.data?.transactions ?? []} empty="Aucun transfert confirmé" /></Card>
      </div>
    </div>
  );
}
