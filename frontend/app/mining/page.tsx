'use client';
import { useState } from 'react';
import { Download, Pickaxe, Server, Terminal, Users } from 'lucide-react';
import { isValidAddress } from '@nova/shared';
import { useApi, type Info } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { fr } from '@/lib/bank';
import { Card, PageHeader, formatHashrate } from '@/components/ui';
import { MinerStats } from '@/components/MinerStats';

const STEPS = [
  ['Installez Node.js', 'Version 18 ou plus, depuis nodejs.org (bouton « LTS »). Une seule fois.'],
  ['Téléchargez les 2 fichiers', 'Le programme et son lanceur, dans le même dossier.'],
  ['Double-cliquez sur lancer-mineur.bat', 'Un menu s’ouvre : collez l’adresse NVC qui recevra les récompenses (banque → Profil), choisissez le nombre de cœurs et le mode (pool conseillé), puis « Démarrer ».'],
  ['Suivez votre puissance', 'En direct ici ou dans la banque, rubrique « Mon minage ». Ctrl+C dans la fenêtre pour arrêter.'],
];

interface PoolStats { address: string; feePercent: number; miners: number; hashrate: number; shareDifficulty: number; blocks: { height: number; at: number; reward: string; miners: number }[] }
interface PoolMiner { hashrate: number; roundPercent: number; paid: string }

function PoolCard({ address }: { address: string | null }) {
  const st = useApi<PoolStats>('/pool/stats');
  const me = useApi<PoolMiner>(address ? `/pool/miner/${address}` : null);
  if (st.error) return null; // nœud sans pool
  const s = st.data;
  return (
    <Card className="space-y-4">
      <div className="flex items-start gap-3"><Users className="mt-1 h-6 w-6 shrink-0 text-violet-300" />
        <div><h2 className="font-semibold">Pool de minage NovaCoin</h2>
          <p className="text-sm text-slate-400">Les mineurs mettent leur puissance en commun : au lieu d’attendre de trouver seul un bloc entier, chacun reçoit régulièrement sa part de chaque bloc trouvé par le pool,
            proportionnelle au travail fourni (moins {s?.feePercent ?? 1} % de frais). Paiement automatique par transaction, visible dans la banque. Mode « pool » dans le menu du mineur.</p></div></div>
      <div className="grid gap-3 sm:grid-cols-4 text-sm">
        {[['Mineurs', s ? String(s.miners) : '…'], ['Puissance du pool', s ? formatHashrate(s.hashrate) : '…'], ['Blocs trouvés', s ? String(s.blocks.length) : '…'], ['Ma part de la manche', me.data ? `${me.data.roundPercent.toLocaleString('fr-FR')} %` : '—']].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-white/10 p-3"><div className="text-xs text-slate-400">{k}</div><div className="text-lg font-semibold">{v}</div></div>))}
      </div>
      {me.data && <p className="text-sm text-slate-300">Reçu du pool : <strong>{fr(me.data.paid, 2)} NVC</strong> · ma puissance prouvée : <strong>{formatHashrate(me.data.hashrate)}</strong> (sur 10 min)</p>}
    </Card>
  );
}

export default function MiningPage() {
  const w = useWallet();
  const info = useApi<Info>('/info');
  const [typed, setTyped] = useState('');
  const address = isValidAddress(typed.trim()) ? typed.trim() : w.address;
  return (
    <div className="space-y-5">
      <PageHeader title="Minage" subtitle="Minez des NVC avec la puissance de calcul de votre ordinateur" />
      <Card className="space-y-5">
        <div className="flex items-start gap-3">
          <Pickaxe className="mt-1 h-6 w-6 shrink-0 text-violet-300" />
          <p className="text-sm text-slate-300">
            Le minage se fait sur <strong>votre ordinateur</strong>, pas sur le site : le programme demande le prochain bloc au réseau, cherche la solution, et chaque bloc trouvé
            rapporte <strong>{info.data ? fr(info.data.reward, 2) : '…'} NVC</strong> à l’adresse choisie. La difficulté s’ajuste pour qu’un bloc soit trouvé environ toutes les minutes par l’ensemble des mineurs.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <a href="/mineur/lancer-mineur.bat" download className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-nova-violet to-nova-blue px-5 py-3 text-sm font-semibold"><Download className="h-4 w-4" />lancer-mineur.bat (Windows)</a>
          <a href="/mineur/nova-miner.mjs" download className="inline-flex items-center gap-2 rounded-xl border border-white/15 px-5 py-3 text-sm font-semibold hover:bg-white/5"><Download className="h-4 w-4" />nova-miner.mjs (le programme)</a>
        </div>
        <ol className="grid gap-3 sm:grid-cols-2">
          {STEPS.map(([t, d], i) => (
            <li key={t} className="rounded-xl border border-white/10 p-4">
              <div className="text-xs font-semibold text-violet-300">Étape {i + 1}</div>
              <div className="mt-1 font-semibold">{t}</div>
              <p className="mt-1 text-sm text-slate-400">{d}</p>
            </li>
          ))}
        </ol>
        <p className="flex items-start gap-2 text-xs text-slate-500"><Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0" />Mac ou Linux : ouvrez un terminal dans le dossier et tapez « node nova-miner.mjs ». Le code est lisible en entier dans le fichier, sans dépendance.</p>
      </Card>

      <PoolCard address={address} />

      <Card className="space-y-4">
        <div className="flex items-start gap-3"><Server className="mt-1 h-6 w-6 shrink-0 text-violet-300" />
          <div><h2 className="font-semibold">Héberger un nœud</h2>
            <p className="text-sm text-slate-400">Un nœud garde une copie complète de la blockchain et vérifie chaque bloc. Plus il y a de nœuds chez des personnes différentes, moins NovaCoin dépend d’un seul serveur.
              Il se synchronise tout seul avec le réseau. Le mineur peut l’utiliser (menu 4 : http://localhost:4000). Nécessite Node.js 22 ou plus.</p></div></div>
        <div className="flex flex-wrap gap-3">
          <a href="/noeud/lancer-noeud.bat" download className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-nova-violet to-nova-blue px-5 py-3 text-sm font-semibold"><Download className="h-4 w-4" />lancer-noeud.bat (Windows)</a>
          <a href="/noeud/nova-node.mjs" download className="inline-flex items-center gap-2 rounded-xl border border-white/15 px-5 py-3 text-sm font-semibold hover:bg-white/5"><Download className="h-4 w-4" />nova-node.mjs (le nœud)</a>
        </div>
        <p className="text-xs text-slate-500">Mac ou Linux : PEERS=wss://novacoin-k283.onrender.com/p2p DB_PATH=nova-data/node.db AUDIT_LOG=nova-data/audit.log node nova-node.mjs</p>
      </Card>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h2 className="font-semibold">Suivre un mineur</h2><p className="text-xs text-slate-400 break-all">{address ?? 'Collez une adresse NVC ou ouvrez votre wallet.'}</p></div>
          <input className="input max-w-md font-mono text-xs" placeholder="Autre adresse nvc… (facultatif)" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Adresse à suivre" />
        </div>
        {address && <MinerStats address={address} />}
      </Card>

      <p className="text-xs text-slate-500">Le minage consomme de l’électricité et fait chauffer l’ordinateur. Les NVC n’ont pas de cours en euros : minez pour participer au réseau, pas pour gagner de l’argent.</p>
    </div>
  );
}
