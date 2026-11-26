'use client';
import Link from 'next/link';
import { ArrowDownLeft, ArrowUpRight, Pickaxe } from 'lucide-react';
import { formatAmount } from '@nova/shared';
import type { TxView } from '@/lib/api';
import { Badge, Empty, short, timeAgo } from './ui';

/** Liste de transactions ; si `me` est fourni, affiche le sens (envoyé/reçu) du point de vue de ce wallet. */
export function TxList({ txs, me, empty = 'Aucune transaction' }: { txs: TxView[]; me?: string | null; empty?: string }) {
  if (!txs.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="divide-y divide-white/5">
      {txs.map((t) => {
        const coinbase = t.from === 'COINBASE';
        const out = me ? t.from === me : false;
        const Icon = coinbase ? Pickaxe : out ? ArrowUpRight : ArrowDownLeft;
        const color = coinbase ? 'text-amber-300 bg-amber-500/10' : out ? 'text-rose-300 bg-rose-500/10' : 'text-emerald-300 bg-emerald-500/10';
        const other = out ? t.to : t.from;
        return (
          <li key={t.hash}>
            <Link href={`/explorer/tx/${t.hash}`} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-3 transition hover:bg-white/[0.03]">
              <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${color}`}><Icon className="h-4 w-4" /></div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm font-medium">
                  {coinbase ? 'Récompense de minage' : me ? (out ? 'Envoyé' : 'Reçu') : 'Transfert'}
                  {t.status === 'pending' ? <Badge tone="amber">En attente</Badge> : <Badge tone="green">{t.confirmations ?? ''} conf.</Badge>}
                </div>
                <div className="truncate font-mono text-xs text-slate-500">
                  {t.memo ? `« ${t.memo} »` : me ? (coinbase ? `bloc #${t.blockHeight ?? '…'}` : short(other, 10)) : `${short(t.from, 6)} → ${short(t.to, 6)}`} · {timeAgo(t.timestamp)}
                </div>
              </div>
              <div className={`text-right text-sm font-semibold ${out ? 'text-rose-300' : 'text-emerald-300'}`}>
                {me ? (out ? '−' : '+') : ''}{formatAmount(t.amount, 4)}
                <div className="text-xs font-normal text-slate-500">{out && `frais ${formatAmount(t.fee)}`}</div>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
