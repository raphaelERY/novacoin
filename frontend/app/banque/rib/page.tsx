'use client';
import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Printer } from 'lucide-react';
import { parseAmount } from '@nova/shared';
import { useWallet } from '@/lib/wallet';
import { accountNumber, useHolder } from '@/lib/bank';
import { CopyButton } from '@/components/ui';
import { BButton, BCard, bInput, bLabel } from '@/components/bank';

export default function Rib() {
  const me = useWallet().unlocked!.address;
  const [holder, setHolder] = useHolder();
  const [amount, setAmount] = useState('');
  const valid = (() => { try { return amount ? parseAmount(amount) > 0n : false; } catch { return false; } })();
  const uri = `novacoin:${me}${valid ? `?amount=${amount.replace(',', '.')}` : ''}`;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold print:hidden">Mon RIB — recevoir des NVC</h1>
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <BCard className="print:border-slate-400 print:shadow-none">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div><div className="text-xs uppercase tracking-wider text-slate-500">Relevé d’identité de compte</div><div className="text-lg font-bold">NovaCoin Banque</div></div>
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-violet-600 to-[#1e2a5a] font-black text-white">N</div>
          </div>
          <dl className="mt-4 space-y-4 text-sm">
            <div><dt className="text-slate-500">Titulaire du compte</dt><dd className="text-base font-semibold">{holder || '—'}</dd></div>
            <div><dt className="text-slate-500">Numéro de compte</dt>
              <dd className="flex items-center gap-1 font-mono text-base font-semibold tracking-wide text-slate-900">{accountNumber(me)}<span className="text-slate-500 print:hidden"><CopyButton text={me} className="text-slate-500 hover:bg-slate-100 hover:text-slate-900" /></span></dd>
              <dd className="mt-1 break-all font-mono text-xs text-slate-400">{me}</dd></div>
            <div><dt className="text-slate-500">Devise</dt><dd className="font-semibold">NovaCoin (NVC)</dd></div>
          </dl>
          <div className="mt-6 flex items-center gap-4">
            <div className="rounded-xl border border-slate-200 p-2"><QRCodeSVG value={uri} size={140} level="M" /></div>
            <p className="text-sm text-slate-500">Scannez ce QR code pour envoyer des NVC sur ce compte{valid ? ` (${amount} NVC demandés)` : ''}.</p>
          </div>
        </BCard>
        <BCard className="space-y-4 print:hidden">
          <div><label htmlFor="holder" className={bLabel}>Nom du titulaire affiché</label>
            <input id="holder" className={bInput} value={holder} onChange={(e) => setHolder(e.target.value)} placeholder="Votre nom" maxLength={60} />
            <p className="mt-1 text-xs text-slate-400">Enregistré sur cet appareil uniquement, jamais sur la blockchain.</p></div>
          <div><label htmlFor="amt" className={bLabel}>Demander un montant (facultatif)</label>
            <input id="amt" className={bInput} inputMode="decimal" placeholder="0,00 NVC" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className="flex flex-wrap gap-2">
            <BButton variant="ghost" onClick={() => window.print()}><Printer className="h-4 w-4" />Imprimer le RIB</BButton>
            <CopyButton text={uri} label="Copier le lien de paiement" className="text-slate-500 hover:bg-slate-100 hover:text-slate-900" />
          </div>
        </BCard>
      </div>
    </div>
  );
}
