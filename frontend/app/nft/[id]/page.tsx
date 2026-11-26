'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { CheckCircle2, Clock, Wallet } from 'lucide-react';
import { formatAmount, signTransaction } from '@nova/shared';
import { api, post, useApi, type AddressInfo } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { eur, imageUrl, type Order, type ShopInfo, type ShopItem } from '@/lib/shop';
import { Button, Card, ErrorBox, Spinner, short } from '@/components/ui';
import { WalletGate } from '@/components/WalletGate';
import { PayPalButton } from '@/components/PayPalButton';

function OrderStatus({ id }: { id: string }) {
  const { data: o } = useApi<Order>(`/shop/orders/${id}`);
  const steps: Record<Order['status'], string> = {
    pending: 'En attente du paiement (confirmé au prochain bloc, ~1 min)',
    paid: 'Paiement reçu : création du NFT…', sent: 'NFT en cours d’inscription dans la blockchain…',
    delivered: 'NFT livré dans votre compte !', refund: 'Stock épuisé après paiement : contactez le vendeur pour un remboursement.',
  };
  if (!o) return null;
  return (
    <div className={`flex items-start gap-3 rounded-xl border p-4 text-sm ${o.status === 'delivered' ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200' : 'border-white/10 bg-white/5'}`} role="status">
      {o.status === 'delivered' ? <CheckCircle2 className="h-5 w-5 shrink-0" /> : <Clock className="h-5 w-5 shrink-0 animate-pulse" />}
      <div>
        <div className="font-medium">{steps[o.status]}</div>
        {o.edition && <div className="text-xs text-slate-400">Exemplaire n° {o.edition}</div>}
        {o.status === 'delivered' && <Link href="/nft/mes-nft" className="mt-1 inline-block text-xs underline">Voir mes NFT</Link>}
      </div>
    </div>
  );
}

function PayNvc({ item, payTo, onOrder }: { item: ShopItem; payTo: string; onOrder: (id: string) => void }) {
  const kp = useWallet().unlocked!;
  const me = useApi<AddressInfo>(`/address/${kp.address}?limit=0`);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const fee = 1000n;
  const enough = me.data ? BigInt(me.data.spendable) >= BigInt(item.priceNvc) + fee : true;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-400">Depuis votre compte {short(kp.address, 6)} — disponible : {me.data ? formatAmount(me.data.spendable) : '…'} NVC</p>
      {err && <ErrorBox>{err}</ErrorBox>}
      <Button className="w-full py-3" loading={busy} disabled={!enough || payTo === kp.address} onClick={async () => {
        setBusy(true); setErr('');
        try {
          const o = await post<{ orderId: string; payTo: string; amount: string; memo: string }>('/shop/orders', { itemId: item.id, buyer: kp.address, method: 'nvc' });
          const { nextNonce } = await api<AddressInfo>(`/address/${kp.address}?limit=0`);
          // virement signé sur cet appareil, avec le libellé de la commande : le serveur le reconnaît dans le prochain bloc
          await post('/transactions', signTransaction({ from: kp.address, to: o.payTo, amount: o.amount, fee: fee.toString(), nonce: nextNonce, timestamp: Date.now(), memo: o.memo }, kp.privateKey));
          onOrder(o.orderId);
        } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
      }}>Payer {formatAmount(item.priceNvc)} NVC</Button>
      {!enough && <p className="text-xs text-rose-300">Solde insuffisant (prix + 0,00001 NVC de frais).</p>}
    </div>
  );
}

export default function ItemPage() {
  const { id } = useParams<{ id: string }>();
  const { data: item, error } = useApi<ShopItem>(`/shop/items/${id}`);
  const shop = useApi<ShopInfo>('/shop');
  const w = useWallet();
  const [method, setMethod] = useState<'nvc' | 'paypal'>('nvc');
  const [orderId, setOrderId] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const pending = useRef<string | null>(null);
  useEffect(() => { if (!shop.data?.paypal || !item?.priceEurCents) setMethod('nvc'); }, [shop.data, item]);

  const createOrder = useCallback(async () => {
    const o = await post<{ orderId: string; paypalOrderId: string }>('/shop/orders', { itemId: id, buyer: w.address, method: 'paypal' });
    pending.current = o.orderId;
    return o.paypalOrderId;
  }, [id, w.address]);
  const onApprove = useCallback(async () => {
    if (!pending.current) return;
    try { await post(`/shop/orders/${pending.current}/capture`, {}); setOrderId(pending.current); } catch (e) { setErr((e as Error).message); }
  }, []);

  if (error) return <ErrorBox>{error}</ErrorBox>;
  if (!item) return <Spinner />;
  const paypalOk = !!shop.data?.paypal && item.priceEurCents > 0;
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div className="card overflow-hidden p-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl(item.image)} alt={item.name} className="aspect-square w-full object-cover" />
      </div>
      <div className="space-y-5">
        <div>
          <div className="text-sm uppercase tracking-wider text-fuchsia-300">{item.collection}</div>
          <h1 className="text-3xl font-bold">{item.name}</h1>
          {item.description && <p className="mt-3 whitespace-pre-line text-slate-300">{item.description}</p>}
          <p className="mt-3 text-sm text-slate-400">{item.remaining} exemplaire(s) disponible(s) sur {item.supply} · chaque NFT est numéroté et unique</p>
        </div>
        <Card>
          <div className="text-sm text-slate-400">Prix</div>
          <div className="text-3xl font-bold">{formatAmount(item.priceNvc)} NVC</div>
          {item.priceEurCents > 0 && <div className="text-slate-400">ou {eur(item.priceEurCents)} par PayPal</div>}

          {orderId ? <div className="mt-4"><OrderStatus id={orderId} /></div> : item.remaining === 0 ? (
            <p className="mt-4 rounded-xl bg-rose-500/10 p-3 text-sm text-rose-200">Cette collection est épuisée.</p>
          ) : (
            <div className="mt-5 space-y-4">
              {paypalOk && (
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-ink-800 p-1 text-sm" role="tablist" aria-label="Moyen de paiement">
                  {(['nvc', 'paypal'] as const).map((m) => (
                    <button key={m} role="tab" aria-selected={method === m} onClick={() => setMethod(m)} className={`rounded-lg py-2 font-medium ${method === m ? 'bg-white/10 text-white' : 'text-slate-400'}`}>
                      {m === 'nvc' ? 'Payer en NVC' : 'PayPal / carte'}
                    </button>
                  ))}
                </div>
              )}
              {err && <ErrorBox>{err}</ErrorBox>}
              {method === 'nvc' ? (
                <WalletGate requireUnlock>{shop.data?.payTo && <PayNvc item={item} payTo={shop.data.payTo} onOrder={setOrderId} />}</WalletGate>
              ) : (
                <WalletGate>
                  <p className="mb-3 flex items-center gap-1.5 text-sm text-slate-400"><Wallet className="h-4 w-4" />Le NFT sera envoyé sur votre compte {w.address && short(w.address, 6)}.</p>
                  <PayPalButton clientId={shop.data!.paypal!.clientId} createOrder={createOrder} onApprove={onApprove} onError={setErr} />
                </WalletGate>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
