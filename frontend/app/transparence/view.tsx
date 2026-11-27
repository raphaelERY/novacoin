'use client';
import Link from 'next/link';
import { CONFIG, UNIT, lockedPremine } from '@nova/shared';
import { useApi, type AddressInfo } from '@/lib/api';
import { fr } from '@/lib/bank';
import { TxList } from '@/components/TxList';
import { Card, PageHeader } from '@/components/ui';
import { BurnCounter } from '@/components/BurnCounter';

const DAY = 86_400_000;
const total = BigInt(CONFIG.premineAmount) * UNIT(CONFIG);
const step = BigInt(CONFIG.vestingPerPeriod) * UNIT(CONFIG);
const count = Number((total + step - 1n) / step);
// La tranche n est libérée au début de la période n (la première dès le démarrage) : même règle que shared/src/vesting.ts
const tranches = Array.from({ length: count }, (_, i) => {
  const at = CONFIG.vestingStart + i * CONFIG.vestingPeriodDays * DAY;
  return { n: i + 1, at, left: lockedPremine(CONFIG, at) };
});
const date = (t: number) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const nvc = (u: bigint | string) => `${fr(u, 0)} NVC`;

export function Transparency() {
  const { data } = useApi<AddressInfo>(`/address/${CONFIG.premineAddress}?limit=20`);
  const now = Date.now();
  const locked = data ? BigInt(data.locked) : lockedPremine(CONFIG, now);
  const next = tranches.find((t) => t.at > now);
  const started = now >= CONFIG.vestingStart;
  const pct = started ? Number(((total - locked) * 1000n) / total) / 10 : 0;
  const stats = [
    ['Attribué au créateur (bloc genèse)', nvc(total)],
    ['Encore verrouillé par le code', nvc(locked)],
    ['Solde actuel du compte', data ? nvc(data.balance) : '…'],
    ['Dépensable aujourd’hui', data ? nvc(data.spendable) : '…'],
  ];
  return (
    <div className="space-y-5">
      <PageHeader title="Transparence" subtitle="La part du créateur, en direct depuis la blockchain. Rien n’est saisi à la main." />
      {now < CONFIG.vestingStart && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
          Le verrouillage démarre le <strong>{date(CONFIG.vestingStart)}</strong>. Jusque-là, la règle ne bloque encore rien.
        </div>
      )}
      <BurnCounter />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map(([k, v]) => <Card key={k}><div className="text-xs text-slate-400">{k}</div><div className="mt-1 text-xl font-bold tabular-nums">{v}</div></Card>)}
      </div>
      <Card className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">{started ? `Libération : ${pct.toLocaleString('fr-FR')} %` : 'Calendrier pas encore démarré'}</h2>
          <span className="text-sm text-slate-400">{next ? `Prochaine tranche : ${fr(step, 0)} NVC le ${date(next.at)}` : 'Tout est libéré.'}</span>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Part du premine libérée">
          <div className="h-full rounded-full bg-gradient-to-r from-nova-violet to-nova-blue" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-sm text-slate-400">
          Règle de consensus : une transaction du compte créateur qui ferait passer son solde sous la part encore verrouillée est <strong className="text-slate-200">refusée par chaque nœud</strong>.
          {' '}<a className="underline" href="https://github.com/raphaelERY/novacoin/blob/main/shared/src/vesting.ts" target="_blank" rel="noreferrer">Voir le code</a>
          {' · '}<Link className="underline" href={`/explorer/address/${CONFIG.premineAddress}`}>Voir le compte dans l’explorateur</Link>
        </p>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-semibold">Calendrier ({count} tranches)</h2>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-400"><th className="pb-2">Tranche</th><th className="pb-2">Date</th><th className="pb-2 text-right">Reste verrouillé</th></tr></thead>
            <tbody>{tranches.map((t) => (
              <tr key={t.n} className={`border-t border-white/5 ${t.at <= now ? 'text-slate-500' : ''}`}>
                <td className="py-1.5">{t.n}{t.at <= now && ' ✓'}</td><td>{date(t.at)}</td><td className="text-right tabular-nums">{nvc(t.left)}</td>
              </tr>))}</tbody>
          </table>
        </Card>
        <Card>
          <h2 className="mb-2 font-semibold">Dernières opérations du compte créateur</h2>
          <TxList txs={[...(data?.pending ?? []), ...(data?.transactions ?? [])]} me={CONFIG.premineAddress} empty="Aucune opération" />
        </Card>
      </div>
    </div>
  );
}
