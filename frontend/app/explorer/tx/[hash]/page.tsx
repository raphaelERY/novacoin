'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useApi, type TxView } from '@/lib/api';
import { AddressLink, Amount, Badge, Card, CopyButton, ErrorBox, PageHeader, Spinner } from '@/components/ui';

export default function TxPage() {
  const { hash } = useParams<{ hash: string }>();
  const { data: t, error } = useApi<TxView>(`/transactions/${hash}`);
  if (error) return <ErrorBox>{error}</ErrorBox>;
  if (!t) return <Spinner />;
  const rows: [string, React.ReactNode][] = [
    ['Hash', <span key="h" className="mono flex items-center gap-1">{t.hash}<CopyButton text={t.hash} /></span>],
    ['Statut', t.status === 'pending' ? <Badge tone="amber">En attente dans la mempool</Badge> : <Badge tone="green">Confirmée · {t.confirmations} confirmation(s)</Badge>],
    ['Bloc', t.blockHeight !== undefined ? <Link href={`/explorer/block/${t.blockHeight}`} className="text-blue-300 hover:underline">#{t.blockHeight}</Link> : '—'],
    ['De', <AddressLink key="f" address={t.from} n={20} />],
    ['Vers', <AddressLink key="t" address={t.to} n={20} />],
    ...(t.memo ? [['Libellé', t.memo] as [string, React.ReactNode]] : []),
    ['Montant', <Amount key="a" units={t.amount} className="font-semibold" />],
    ['Frais', <Amount key="fe" units={t.fee} />],
    ['Nonce', t.nonce],
    ['Horodatage', new Date(t.timestamp).toLocaleString('fr-FR')],
    ['Clé publique', <span key="p" className="mono text-xs">{t.publicKey || '—'}</span>],
    ['Signature ed25519', <span key="s" className="mono text-xs">{t.signature || '—'}</span>],
  ];
  return (
    <div className="space-y-4">
      <PageHeader title="Transaction" subtitle={t.from === 'COINBASE' ? 'Récompense de bloc (coinbase)' : 'Transfert signé'} />
      <Card><dl className="divide-y divide-white/5 text-sm">{rows.map(([k, v]) => (
        <div key={k} className="grid gap-1 py-2.5 sm:grid-cols-[180px_1fr]"><dt className="text-slate-400">{k}</dt><dd className="min-w-0">{v}</dd></div>))}</dl></Card>
    </div>
  );
}
