'use client';
import { Activity, Cpu, Trophy } from 'lucide-react';
import { useApi } from '@/lib/api';
import { fr } from '@/lib/bank';
import { formatHashrate } from './ui';

interface MinerInfo {
  live: { hashrate: number; threads: number; at: number } | null; blocks24h: number; provenHashrate: number;
  totalBlocks: number; totalReward: string; difficulty: number; targetBlockTime: number;
  recent: { height: number; hash: string; timestamp: number; reward: string }[];
}

/** Suivi d'un mineur : puissance déclarée par le programme (en direct) et blocs réellement trouvés (preuve). */
export function MinerStats({ address, compact = false }: { address: string; compact?: boolean }) {
  const { data } = useApi<MinerInfo>(`/mining/address/${address}`);
  if (!data) return <p className="text-sm text-neutral-500">Chargement…</p>;
  const tiles = [
    { icon: Activity, k: 'Puissance en direct', v: data.live ? formatHashrate(data.live.hashrate) : 'Arrêté', h: data.live ? `${data.live.threads} cœur(s) · déclarée par le programme` : 'aucun mineur actif sur ce compte' },
    { icon: Cpu, k: 'Puissance prouvée (24 h)', v: formatHashrate(data.provenHashrate), h: `${data.blocks24h} bloc(s) trouvé(s) en 24 h` },
    { icon: Trophy, k: 'Gagné en minant', v: `${fr(data.totalReward, 2)} NVC`, h: `${data.totalBlocks} bloc(s) au total` },
  ];
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.k} className="rounded-2xl border border-white/10 p-3">
            <div className="flex items-center gap-1.5 text-xs text-neutral-400"><t.icon className="h-3.5 w-3.5" />{t.k}</div>
            <div className={`mt-1 text-lg font-semibold tabular-nums ${t.k.startsWith('Puissance en') && data.live ? 'text-emerald-400' : ''}`}>{t.v}</div>
            <div className="text-xs text-neutral-500">{t.h}</div>
          </div>
        ))}
      </div>
      {!compact && data.recent.length > 0 && (
        <ul className="divide-y divide-white/[0.06] text-sm">
          {data.recent.map((b) => (
            <li key={b.hash} className="flex justify-between py-2">
              <a href={`/explorer/block/${b.height}`} className="hover:underline">Bloc #{b.height} · {new Date(b.timestamp).toLocaleString('fr-FR')}</a>
              <span className="text-emerald-400">+{fr(b.reward, 2)} NVC</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
