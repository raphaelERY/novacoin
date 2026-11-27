'use client';
import { Flame } from 'lucide-react';
import { NAMES_ADDRESS } from '@nova/shared';
import { useApi, type AddressInfo } from '@/lib/api';
import { fr } from '@/lib/bank';

// Adresses sans clé privée : tout ce qui y arrive est détruit pour toujours. shortcut: une seule pour l'instant (pseudos), ajouter les suivantes ici.
const BURN = [NAMES_ADDRESS];

/** Compteur public des NVC brûlés, lu en direct sur la blockchain. */
export function BurnCounter() {
  const { data } = useApi<AddressInfo>(`/address/${BURN[0]}?limit=0`);
  const burned = data ? BigInt(data.balance) : null;
  return (
    <div className="flex items-center gap-4 rounded-3xl border border-orange-400/20 bg-gradient-to-br from-orange-500/[0.08] to-transparent p-5">
      <div className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-orange-500/15"><Flame className="h-6 w-6 text-orange-400" /></div>
      <div className="min-w-0">
        <div className="text-xs uppercase tracking-wider text-orange-300/80">NVC brûlés pour toujours</div>
        <div className="text-2xl font-semibold tabular-nums" aria-live="polite">{burned === null ? '…' : `${fr(burned)} NVC`}</div>
        <div className="text-xs text-neutral-500">Envoyés à une adresse dont personne n’a la clé : ils ne pourront plus jamais circuler.</div>
      </div>
    </div>
  );
}
