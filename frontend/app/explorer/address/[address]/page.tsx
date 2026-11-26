'use client';
import { useParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { formatAmount } from '@nova/shared';
import { useApi, type AddressInfo } from '@/lib/api';
import { TxList } from '@/components/TxList';
import { Card, CopyButton, ErrorBox, PageHeader, Spinner, Stat } from '@/components/ui';

export default function AddressPage() {
  const { address } = useParams<{ address: string }>();
  const { data: a, error } = useApi<AddressInfo>(`/address/${address}?limit=100`);
  if (error) return <ErrorBox>{error}</ErrorBox>;
  if (!a) return <Spinner />;
  return (
    <div className="space-y-4">
      <PageHeader title="Adresse" />
      <Card className="flex flex-col items-center gap-4 sm:flex-row">
        <div className="rounded-xl bg-white p-2"><QRCodeSVG value={`novacoin:${a.address}`} size={96} /></div>
        <div className="mono flex min-w-0 items-center gap-1 text-sm">{a.address}<CopyButton text={a.address} /></div>
      </Card>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Solde" value={`${formatAmount(a.balance)} NVC`} />
        <Stat label="En attente" value={`+${formatAmount(a.pendingIn)} / −${formatAmount(a.pendingOut)}`} />
        <Stat label="Transactions" value={a.txCount} hint={`nonce ${a.nonce}`} />
        <Stat label="Blocs minés" value={a.minedBlocks} />
      </div>
      <Card><h3 className="mb-2 text-sm font-semibold text-slate-300">Historique (100 dernières)</h3><TxList txs={[...a.pending, ...a.transactions]} me={a.address} /></Card>
    </div>
  );
}
