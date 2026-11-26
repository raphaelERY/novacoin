'use client';
import { useState } from 'react';
import Link from 'next/link';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowDownToLine, Lock, Pickaxe, Send, Unlock } from 'lucide-react';
import { formatAmount } from '@nova/shared';
import { api, useApi, type AddressInfo, type TxView } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { WalletGate } from '@/components/WalletGate';
import { TxList } from '@/components/TxList';
import { Button, Card, CopyButton, ErrorBox, PageHeader, Stat } from '@/components/ui';

const PAGE = 25;

function WalletView({ address }: { address: string }) {
  const w = useWallet();
  const { data, error } = useApi<AddressInfo>(`/address/${address}?limit=${PAGE}`);
  const [more, setMore] = useState<TxView[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const history = [...(data?.pending ?? []), ...(data?.transactions ?? []), ...more];
  const loaded = (data?.transactions.length ?? 0) + more.length;

  return (
    <>
      <PageHeader title="Mon wallet" subtitle="Adresse, solde et historique complet"
        action={w.unlocked ? <Button variant="ghost" onClick={w.lock}><Lock className="h-4 w-4" />Verrouiller</Button> : <Link href="/send"><Button variant="ghost"><Unlock className="h-4 w-4" />Déverrouiller pour envoyer</Button></Link>} />
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card className="flex flex-col items-center text-center">
          <div className="rounded-2xl bg-white p-3"><QRCodeSVG value={`novacoin:${address}`} size={200} level="M" /></div>
          <div className="mt-4 text-xs uppercase tracking-wider text-slate-400">Adresse publique</div>
          <div className="mono mt-1 text-sm">{address}</div>
          <CopyButton text={address} label="Copier l’adresse" />
          <div className="mt-4 grid w-full grid-cols-2 gap-2">
            <Link href="/send"><Button className="w-full"><Send className="h-4 w-4" />Envoyer</Button></Link>
            <Link href="/receive"><Button variant="ghost" className="w-full"><ArrowDownToLine className="h-4 w-4" />Recevoir</Button></Link>
          </div>
        </Card>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Solde confirmé" value={data ? `${formatAmount(data.balance)} NVC` : '—'} />
            <Stat label="Disponible" value={data ? `${formatAmount(data.spendable)} NVC` : '—'} hint={data && data.locked !== '0' ? `${formatAmount(data.locked, 0)} NVC bloqués (libération progressive)` : 'après tx en attente'} />
            <Stat label="Transactions" value={data?.txCount ?? '—'} hint={`nonce ${data?.nonce ?? 0}`} />
            <Stat icon={<Pickaxe className="h-3.5 w-3.5" />} label="Blocs minés" value={data?.minedBlocks ?? '—'} />
          </div>
          <Card>
            <h3 className="mb-2 text-sm font-semibold text-slate-300">Historique</h3>
            <TxList txs={history} me={address} empty="Aucune transaction. Recevez des NVC ou minez un bloc !" />
            {data && loaded < data.txCount && (
              <Button variant="ghost" className="mt-3 w-full" loading={loadingMore} onClick={async () => {
                setLoadingMore(true);
                try { const r = await api<AddressInfo>(`/address/${address}?limit=${PAGE}&offset=${loaded}`); setMore((m) => [...m, ...r.transactions]); }
                finally { setLoadingMore(false); }
              }}>Charger plus</Button>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

export default function WalletPage() {
  const { address } = useWallet();
  return <WalletGate>{address && <WalletView address={address} />}</WalletGate>;
}
