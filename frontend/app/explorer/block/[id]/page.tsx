'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useApi, type BlockDetail } from '@/lib/api';
import { TxList } from '@/components/TxList';
import { AddressLink, Amount, Card, CopyButton, ErrorBox, HashLink, PageHeader, Spinner, formatNumber } from '@/components/ui';

export default function BlockPage() {
  const { id } = useParams<{ id: string }>();
  const { data: b, error } = useApi<BlockDetail>(`/blocks/${id}`);
  if (error) return <ErrorBox>{error}</ErrorBox>;
  if (!b) return <Spinner />;
  const rows: [string, React.ReactNode][] = [
    ['Hash', <span key="h" className="mono flex items-center gap-1">{b.hash}<CopyButton text={b.hash} /></span>],
    ['Bloc précédent', b.height > 0 ? <HashLink href={`/explorer/block/${b.height - 1}`} hash={b.previousHash} n={16} /> : '—'],
    ['Horodatage', new Date(b.timestamp).toLocaleString('fr-FR')],
    ['Confirmations', formatNumber(b.confirmations)],
    ['Mineur', <AddressLink key="m" address={b.miner} n={14} />],
    ['Récompense', b.transactions[0] ? <Amount key="r" units={b.transactions[0].amount} /> : '—'],
    ['Difficulté', formatNumber(b.difficulty)],
    ['Nonce', formatNumber(b.nonce)],
    ['Racine de Merkle', <span key="mr" className="mono">{b.merkleRoot}</span>],
    ['Taille', `${formatNumber(b.size)} octets`],
  ];
  return (
    <div className="space-y-4">
      <PageHeader title={`Bloc #${b.height}`} subtitle={b.height === 0 ? 'Bloc genesis' : `${b.transactions.length} transaction(s)`}
        action={<div className="flex gap-2">
          {b.height > 0 && <Link href={`/explorer/block/${b.height - 1}`} className="rounded-xl border border-white/10 p-2 hover:bg-white/5" aria-label="Bloc précédent"><ChevronLeft className="h-4 w-4" /></Link>}
          {b.confirmations > 1 && <Link href={`/explorer/block/${b.height + 1}`} className="rounded-xl border border-white/10 p-2 hover:bg-white/5" aria-label="Bloc suivant"><ChevronRight className="h-4 w-4" /></Link>}
        </div>} />
      <Card><dl className="divide-y divide-white/5 text-sm">{rows.map(([k, v]) => (
        <div key={k} className="grid gap-1 py-2.5 sm:grid-cols-[180px_1fr]"><dt className="text-slate-400">{k}</dt><dd className="min-w-0">{v}</dd></div>))}</dl></Card>
      <Card><h3 className="mb-2 text-sm font-semibold text-slate-300">Transactions</h3>
        <TxList txs={b.transactions.map((t) => ({ ...t, status: 'confirmed' as const, blockHeight: b.height, confirmations: b.confirmations }))} empty="Aucune transaction (genesis)" /></Card>
    </div>
  );
}
