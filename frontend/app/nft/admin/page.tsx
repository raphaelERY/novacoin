'use client';
import { useState } from 'react';
import Link from 'next/link';
import { formatAmount, parseAmount } from '@nova/shared';
import { post, useApi } from '@/lib/api';
import { eur, imageUrl, type Order, type ShopInfo, type ShopItem } from '@/lib/shop';
import { Badge, Button, Card, ErrorBox, short } from '@/components/ui';

function NewItem({ onCreated }: { onCreated: () => void }) {
  const [f, setF] = useState({ name: '', collection: '', description: '', eur: '0,99', nvc: '1', supply: '100' });
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault(); setErr('');
      try {
        if (!file) throw new Error('Choisissez une image');
        if (file.size > 512 * 1024) throw new Error('Image trop lourde (512 Ko maximum)');
        const cents = Math.round(Number(f.eur.replace(',', '.')) * 100);
        if (!Number.isFinite(cents) || cents < 0) throw new Error('Prix en euros invalide');
        setBusy(true);
        const data = btoa(Array.from(new Uint8Array(await file.arrayBuffer()), (b) => String.fromCharCode(b)).join(''));
        const { hash } = await post<{ hash: string }>('/shop/images', { data });
        await post('/shop/items', { name: f.name, collection: f.collection, description: f.description, image: hash, priceEurCents: cents, priceNvc: parseAmount(f.nvc).toString(), supply: Number(f.supply) });
        setF({ ...f, name: '', collection: '', description: '' }); setFile(null); onCreated();
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="n">Nom</label><input id="n" className="input" maxLength={60} value={f.name} onChange={set('name')} placeholder="Nova Lion" /></div>
        <div><label className="label" htmlFor="c">Collection (unique)</label><input id="c" className="input" maxLength={60} value={f.collection} onChange={set('collection')} placeholder="Lions 2026" /></div>
      </div>
      <div><label className="label" htmlFor="d">Description</label><textarea id="d" className="input min-h-20" maxLength={1000} value={f.description} onChange={set('description')} /></div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label className="label" htmlFor="e">Prix PayPal (€)</label><input id="e" className="input" inputMode="decimal" value={f.eur} onChange={set('eur')} /></div>
        <div><label className="label" htmlFor="v">Prix en NVC</label><input id="v" className="input" inputMode="decimal" value={f.nvc} onChange={set('nvc')} /></div>
        <div><label className="label" htmlFor="s">Exemplaires</label><input id="s" className="input" inputMode="numeric" value={f.supply} onChange={set('supply')} /></div>
      </div>
      <div><label className="label" htmlFor="i">Image (PNG, JPEG, WEBP, GIF — 512 Ko max.)</label>
        <input id="i" type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="block text-sm text-slate-300" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
      {err && <ErrorBox>{err}</ErrorBox>}
      <Button loading={busy}>Mettre en vente</Button>
    </form>
  );
}

export default function ShopAdmin() {
  const session = useApi<{ configured: boolean; admin: boolean }>('/admin/session');
  const shop = useApi<ShopInfo>('/shop');
  const admin = useApi<{ orders: Order[]; items: ShopItem[] }>(session.data?.admin ? '/shop/admin/orders' : null);
  if (session.data && !session.data.admin) return (
    <Card className="mx-auto max-w-md text-center"><p>Connectez-vous d’abord en administrateur dans <Link href="/settings" className="underline">Paramètres → Administration du nœud</Link>, puis revenez ici.</p></Card>
  );
  const s = shop.data;
  const status: Record<Order['status'], 'amber' | 'green' | 'violet' | 'slate'> = { pending: 'slate', paid: 'amber', sent: 'violet', delivered: 'green', refund: 'amber' };
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Administration de la boutique</h1>
      {s && !s.enabled && <ErrorBox>Boutique fermée : ajoutez SHOP_PRIVATE_KEY (commande <code>npm run shop:key</code>) dans les variables d’environnement du serveur.</ErrorBox>}
      {s?.enabled && (
        <Card>
          <div className="grid gap-2 text-sm sm:grid-cols-3">
            <div><div className="text-slate-400">Compte boutique (crée les NFT)</div><div className="font-mono">{short(s.shopAddress!, 8)}</div></div>
            <div><div className="text-slate-400">Réserve pour les frais</div><div className={BigInt(s.shopBalance) < 100_000_000n ? 'text-rose-300' : ''}>{formatAmount(s.shopBalance)} NVC {BigInt(s.shopBalance) < 100_000_000n && '— envoyez-lui quelques NVC'}</div></div>
            <div><div className="text-slate-400">Paiements NVC reçus sur</div><div className="font-mono">{short(s.payTo!, 8)}</div></div>
          </div>
          <p className="mt-2 text-xs text-slate-500">PayPal : {s.paypal ? (s.paypal.live ? 'activé (réel)' : 'activé (mode test sandbox)') : 'désactivé (PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET absents)'}</p>
        </Card>
      )}
      <Card><h2 className="mb-3 font-semibold">Nouvelle collection</h2><NewItem onCreated={() => { void shop.reload(); void admin.reload(); }} /></Card>
      <Card>
        <h2 className="mb-3 font-semibold">Collections</h2>
        <ul className="divide-y divide-white/5 text-sm">
          {admin.data?.items.map((i) => (
            <li key={i.id} className="flex items-center gap-3 py-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl(i.image)} alt="" className="h-10 w-10 rounded-lg object-cover" />
              <div className="flex-1"><div className="font-medium">{i.name} <span className="text-slate-500">· {i.collection}</span></div><div className="text-xs text-slate-400">{formatAmount(i.priceNvc)} NVC · {eur(i.priceEurCents)} · {i.supply - i.remaining}/{i.supply} vendus</div></div>
              <Button variant="ghost" className="py-1.5" onClick={async () => { await post(`/shop/items/${i.id}/active`, { active: !i.active }); void admin.reload(); void shop.reload(); }}>{i.active ? 'Retirer' : 'Remettre en vente'}</Button>
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <h2 className="mb-3 font-semibold">Commandes</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="pb-2">Date</th><th>Acheteur</th><th>Paiement</th><th>N°</th><th>Statut</th></tr></thead>
            <tbody className="divide-y divide-white/5">
              {admin.data?.orders.map((o) => (
                <tr key={o.id}>
                  <td className="py-2 text-slate-400">{new Date(o.createdAt).toLocaleString('fr-FR')}</td>
                  <td className="font-mono text-xs">{short(o.buyer, 6)}</td>
                  <td>{o.method === 'nvc' ? `${formatAmount(o.priceNvc)} NVC` : `${eur(o.priceEurCents)} PayPal`}</td>
                  <td>{o.edition ?? '—'}</td>
                  <td><Badge tone={status[o.status]}>{o.status}</Badge>{o.error && <div className="text-xs text-rose-300">{o.error}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
