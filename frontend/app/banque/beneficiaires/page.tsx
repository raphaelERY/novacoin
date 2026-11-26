'use client';
import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeftRight, Trash2, UserPlus } from 'lucide-react';
import { isValidAddress } from '@nova/shared';
import { useWallet } from '@/lib/wallet';
import { useBeneficiaries } from '@/lib/bank';
import { BButton, BCard, BError, bInput, bLabel } from '@/components/bank';

export default function Beneficiaries() {
  const me = useWallet().unlocked!.address;
  const [ben, setBen] = useBeneficiaries();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [err, setErr] = useState('');

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const a = address.trim(), n = name.trim();
    if (!n) return setErr('Indiquez un nom');
    if (!isValidAddress(a)) return setErr('Numéro de compte invalide (nvc…, 51 caractères)');
    if (a === me) return setErr('C’est votre propre compte');
    if (ben.some((b) => b.address === a)) return setErr('Ce bénéficiaire est déjà enregistré');
    setBen([...ben, { name: n, address: a }].sort((x, y) => x.name.localeCompare(y.name)));
    setName(''); setAddress(''); setErr('');
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Bénéficiaires</h1>
      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <BCard>
          <h2 className="mb-4 flex items-center gap-2 font-semibold"><UserPlus className="h-5 w-5 text-[#1e2a5a]" />Ajouter un bénéficiaire</h2>
          <form onSubmit={add} className="space-y-4">
            <div><label htmlFor="n" className={bLabel}>Nom</label><input id="n" className={bInput} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. : Marie Dupont" maxLength={60} /></div>
            <div><label htmlFor="a" className={bLabel}>Numéro de compte</label><input id="a" className={`${bInput} font-mono`} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="nvc…" autoComplete="off" /></div>
            {err && <BError>{err}</BError>}
            <BButton className="w-full">Enregistrer</BButton>
          </form>
          <p className="mt-3 text-xs text-slate-400">La liste est conservée sur cet appareil uniquement.</p>
        </BCard>
        <BCard className="p-0">
          {ben.length === 0 ? <p className="px-5 py-12 text-center text-sm text-slate-500">Aucun bénéficiaire enregistré.</p> : (
            <ul className="divide-y divide-slate-100">
              {ben.map((b) => (
                <li key={b.address} className="flex items-center gap-3 px-5 py-4">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#1e2a5a]/10 font-semibold text-[#1e2a5a]">{b.name.slice(0, 1).toUpperCase()}</div>
                  <div className="min-w-0 flex-1"><div className="font-medium">{b.name}</div><div className="truncate font-mono text-xs text-slate-500">{b.address}</div></div>
                  <Link href={`/banque/virement?to=${b.address}`} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-[#1e2a5a] hover:bg-slate-100"><ArrowLeftRight className="h-4 w-4" /><span className="hidden sm:inline">Virement</span></Link>
                  <button aria-label={`Supprimer ${b.name}`} onClick={() => confirm(`Supprimer ${b.name} ?`) && setBen(ben.filter((x) => x.address !== b.address))} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </BCard>
      </div>
    </div>
  );
}
