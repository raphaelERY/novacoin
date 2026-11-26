'use client';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { formatAmount } from '@nova/shared';
import { useApi } from '@/lib/api';
import { eur, imageUrl, shopRate, type ShopInfo } from '@/lib/shop';
import { ErrorBox, Spinner } from '@/components/ui';

export default function Gallery() {
  const { data, error, loading } = useApi<ShopInfo>('/shop');
  const rate = data ? shopRate(data.items) : null;
  return (
    <div className="space-y-8">
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-fuchsia-600/25 via-nova-violet/20 to-nova-blue/25 p-6 sm:p-10">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-fuchsia-500/30 blur-3xl" />
        <h1 className="relative text-3xl font-bold sm:text-4xl">Collections <span className="gradient-text">Nova NFT</span></h1>
        <p className="relative mt-2 max-w-xl text-slate-300">Des œuvres numérotées et uniques, enregistrées pour toujours dans la blockchain NovaCoin. Payez en NVC depuis votre compte, ou par PayPal.</p>
        {rate && (
          <p className="relative mt-4 inline-block rounded-xl bg-black/30 px-3 py-2 text-sm text-slate-200">
            Dans cette boutique, <strong>1 NVC</strong> permet d’acheter l’équivalent de <strong>{rate.min === rate.max ? eur(Math.round(rate.min * 100)) : `${eur(Math.round(rate.min * 100))} à ${eur(Math.round(rate.max * 100))}`}</strong>.
            <span className="block text-xs text-slate-400">Ce n’est pas un cours de marché : les NVC ne s’échangent pas contre des euros.</span>
          </p>
        )}
      </section>

      {error && <ErrorBox>{error}</ErrorBox>}
      {loading ? <Spinner /> : data && !data.enabled ? (
        <p className="py-16 text-center text-slate-400">La boutique ouvre bientôt.</p>
      ) : data && data.items.length === 0 ? (
        <p className="py-16 text-center text-slate-400">Aucune collection pour le moment.</p>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {data?.items.map((i, k) => (
            <motion.div key={i.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: k * 0.05 }}>
              <Link href={`/nft/${i.id}`} className="card group block overflow-hidden p-0 transition hover:border-fuchsia-400/40">
                <div className="aspect-square overflow-hidden bg-ink-800">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={imageUrl(i.image)} alt={i.name} className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                </div>
                <div className="p-4">
                  <div className="text-xs uppercase tracking-wider text-fuchsia-300">{i.collection}</div>
                  <div className="mt-0.5 text-lg font-semibold">{i.name}</div>
                  <div className="mt-3 flex items-end justify-between">
                    <div className="text-sm"><span className="font-semibold text-white">{formatAmount(i.priceNvc)} NVC</span>{i.priceEurCents > 0 && <span className="text-slate-400"> ou {eur(i.priceEurCents)}</span>}</div>
                    <div className={`text-xs ${i.remaining ? 'text-slate-400' : 'text-rose-300'}`}>{i.remaining ? `${i.remaining} / ${i.supply} restants` : 'Épuisé'}</div>
                  </div>
                </div>
              </Link>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
