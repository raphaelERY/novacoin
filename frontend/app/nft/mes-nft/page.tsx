'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Send } from 'lucide-react';
import { isValidAddress, signTransaction } from '@nova/shared';
import { api, post, useApi, type AddressInfo } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { imageUrl, type Nft } from '@/lib/shop';
import { Button, ErrorBox, Spinner, short } from '@/components/ui';
import { WalletGate } from '@/components/WalletGate';

function SendNft({ nft, onDone }: { nft: Nft; onDone: () => void }) {
  const w = useWallet();
  const [to, setTo] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!w.unlocked) return <WalletGate requireUnlock>{null}</WalletGate>;
  const kp = w.unlocked;
  return (
    <form className="mt-3 space-y-2" onSubmit={async (e) => {
      e.preventDefault(); setErr('');
      if (!isValidAddress(to.trim()) || to.trim() === kp.address) return setErr('Numéro de compte invalide');
      setBusy(true);
      try {
        const { nextNonce } = await api<AddressInfo>(`/address/${kp.address}?limit=0`);
        await post('/transactions', signTransaction({ from: kp.address, to: to.trim(), amount: '0', fee: '1000', nonce: nextNonce, timestamp: Date.now(), nft: { op: 'transfer', id: nft.id } }, kp.privateKey));
        onDone();
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <input className="input font-mono text-xs" placeholder="Compte du destinataire nvc…" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Compte du destinataire" />
      {err && <ErrorBox>{err}</ErrorBox>}
      <Button className="w-full" loading={busy}>Envoyer (frais 0,00001 NVC)</Button>
      <p className="text-xs text-slate-500">L’envoi est définitif et sera confirmé au prochain bloc.</p>
    </form>
  );
}

function List({ address }: { address: string }) {
  const { data, error, reload } = useApi<{ total: number; nfts: Nft[] }>(`/nfts?owner=${address}`);
  const [open, setOpen] = useState<string | null>(null);
  const [sent, setSent] = useState<string[]>([]);
  if (error) return <ErrorBox>{error}</ErrorBox>;
  if (!data) return <Spinner />;
  if (!data.nfts.length) return <p className="py-16 text-center text-slate-400">Vous n’avez pas encore de NFT. <Link href="/nft" className="underline">Découvrir la galerie</Link></p>;
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {data.nfts.map((n) => (
        <div key={n.id} className="card overflow-hidden p-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl(n.image)} alt={n.name} className="aspect-square w-full object-cover" />
          <div className="p-4">
            <div className="text-xs uppercase tracking-wider text-fuchsia-300">{n.collection}</div>
            <div className="font-semibold">{n.name}</div>
            <div className="text-xs text-slate-400">Exemplaire {n.edition} / {n.supply} · <Link className="underline" href={`/explorer/address/${n.creator}`}>créateur {short(n.creator, 5)}</Link></div>
            {sent.includes(n.id) ? <p className="mt-3 text-sm text-amber-200">Envoi en cours de confirmation…</p> : open === n.id
              ? <SendNft nft={n} onDone={() => { setSent([...sent, n.id]); setOpen(null); setTimeout(reload, 1000); }} />
              : <Button variant="ghost" className="mt-3 w-full" onClick={() => setOpen(n.id)}><Send className="h-4 w-4" />Envoyer à quelqu’un</Button>}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function MyNfts() {
  const { address } = useWallet();
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Mes NFT</h1>
      <WalletGate>{address && <List address={address} />}</WalletGate>
    </div>
  );
}
