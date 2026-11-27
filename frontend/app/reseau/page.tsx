'use client';
import Link from 'next/link';
import { Boxes, Cpu, Globe, Server, Timer, Users } from 'lucide-react';
import { useApi, type Info, type Peer } from '@/lib/api';
import { fr } from '@/lib/bank';
import { Card, PageHeader, formatHashrate } from '@/components/ui';

interface Pool { miners: number; hashrate: number; feePercent: number; blocks: { height: number }[] }

/** Une adresse IP n'est jamais affichée en entier (vie privée des personnes qui hébergent un nœud). */
const mask = (r: string) => r.replace(/^::ffff:/, '').replace(/(\d+)\.(\d+)\.\d+\.\d+/, '$1.$2.•.•').replace(/^([0-9a-f]+:[0-9a-f]+):.*$/i, '$1:•');

export default function NetworkPage() {
  const info = useApi<Info>('/info');
  const peers = useApi<{ peers: Peer[] }>('/network/peers');
  const solo = useApi<{ solo: number; soloHashrate: number }>('/network/miners');
  const pool = useApi<Pool>('/pool/stats');
  const sup = useApi<{ circulating: string }>('/supply').data;
  const i = info.data, list = (peers.data?.peers ?? []).filter((p) => p.connected);
  const left = i ? i.nextHalving - i.height : 0;
  const tiles = [
    { icon: Server, k: 'Nœuds connectés', v: i ? String(list.length + 1) : '…', h: 'ce nœud + ses pairs directs' },
    { icon: Users, k: 'Mineurs actifs', v: String((solo.data?.solo ?? 0) + (pool.data?.miners ?? 0)), h: `${solo.data?.solo ?? 0} en solo · ${pool.data?.miners ?? 0} dans le pool` },
    { icon: Cpu, k: 'Puissance de minage', v: formatHashrate((solo.data?.soloHashrate ?? 0) + (pool.data?.hashrate ?? 0)), h: 'solo (déclarée) + pool (prouvée par les parts)' },
    { icon: Boxes, k: 'Hauteur de la chaîne', v: i ? `#${i.height.toLocaleString('fr-FR')}` : '…', h: i ? `difficulté ${i.nextDifficulty.toLocaleString('fr-FR')}` : '' },
    { icon: Timer, k: 'Prochain halving', v: i ? `dans ${left.toLocaleString('fr-FR')} blocs` : '…', h: i ? `≈ ${Math.round((left * i.config.targetBlockTime) / 86_400).toLocaleString('fr-FR')} jours · récompense ${fr(i.reward, 2)} → ${fr(BigInt(i.reward) / 2n, 2)} NVC` : '' },
    { icon: Globe, k: 'NVC en circulation', v: sup ? Number(sup.circulating).toLocaleString('fr-FR', { maximumFractionDigits: 0 }) : '…', h: 'hors part verrouillée et NVC brûlés · 21 000 000 maximum' },
  ];
  return (
    <div className="space-y-5">
      <PageHeader title="Réseau" subtitle="L’état du réseau NovaCoin en direct, tel que le voit ce nœud" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map((t) => (
          <Card key={t.k}><div className="flex items-center gap-2 text-xs text-slate-400"><t.icon className="h-4 w-4" />{t.k}</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{t.v}</div><div className="mt-1 text-xs text-slate-500">{t.h}</div></Card>
        ))}
      </div>
      <Card>
        <h2 className="mb-3 font-semibold">Pairs connectés à ce nœud</h2>
        {list.length === 0 ? <p className="text-sm text-slate-400">Aucun autre nœud connecté pour l’instant. <Link href="/mining" className="underline">Hébergez un nœud</Link> pour renforcer le réseau.</p> : (
          <ul className="divide-y divide-white/5 text-sm">
            {list.map((p, k) => (
              <li key={k} className="flex flex-wrap justify-between gap-2 py-2">
                <span className="font-mono">{p.url ? new URL(p.url.replace(/^ws/, 'http')).host : mask(p.remote)}</span>
                <span className="text-slate-400">{p.inbound ? 'entrant' : 'sortant'} · hauteur #{p.height.toLocaleString('fr-FR')}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-slate-500">Chaque nœud ne connaît que ses voisins directs : la carte complète du réseau n’existe nulle part, c’est voulu. Les adresses IP sont masquées.</p>
      </Card>
      <p className="text-sm text-slate-400">
        Ressources : <Link href="/mining" className="underline">Miner et héberger un nœud</Link> · <Link href="/classement" className="underline">Classement des détenteurs</Link> · <Link href="/marque" className="underline">Kit de marque</Link> · <Link href="/bug-bounty" className="underline">Programme bug bounty</Link> · <a href="https://github.com/raphaelERY/novacoin" className="underline" target="_blank" rel="noreferrer">Code source</a> · <a href="https://github.com/raphaelERY/novacoin/releases" className="underline" target="_blank" rel="noreferrer">Versions</a>
      </p>
    </div>
  );
}
