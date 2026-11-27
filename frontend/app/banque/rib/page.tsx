'use client';
import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AtSign, Printer } from 'lucide-react';
import { NAMES_ADDRESS, NAME_COST, NAME_RE, normName, parseAmount, signTransaction } from '@nova/shared';
import { api, post, useApi, type AddressInfo, type Info } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { accountNumber, fr, useHolder } from '@/lib/bank';
import { CopyButton } from '@/components/ui';
import { BButton, BCard, BError, bInput, bLabel } from '@/components/bank';

/** Réserve un pseudo : virement de 1 unité vers le registre avec le libellé « @pseudo » (voir shared/src/names.ts). */
function Pseudo({ me, name }: { me: string; name: string | null }) {
  const kp = useWallet().unlocked!;
  const info = useApi<Info>('/info');
  const [want, setWant] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (name) return <p className="text-sm text-slate-600">Votre pseudo : <span className="font-semibold text-[#1e2a5a]">@{name}</span>. On peut vous payer en tapant simplement @{name}.</p>;
  const n = normName(want), fee = BigInt(info.data?.config.minFee ?? 1000);
  const reserve = async () => {
    setBusy(true); setErr(''); setMsg('');
    try {
      if (!NAME_RE.test(n)) throw new Error('3 à 20 caractères : lettres minuscules, chiffres ou _');
      const taken = await api(`/names/${n}`).then(() => true, () => false);
      if (taken) throw new Error(`@${n} est déjà pris`);
      const { nextNonce } = await api<AddressInfo>(`/address/${me}?limit=0`);
      await post('/transactions', signTransaction({ from: me, to: NAMES_ADDRESS, amount: NAME_COST.toString(), fee: fee.toString(), nonce: nextNonce, timestamp: Date.now(), memo: `@${n}` }, kp.privateKey));
      setMsg(`Demande envoyée : @${n} sera à vous dès la confirmation (quelques secondes).`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void reserve(); }}>
      <label htmlFor="pseudo" className={bLabel}>Choisir mon pseudo</label>
      <div className="flex gap-2">
        <input id="pseudo" className={bInput} placeholder="@lea" value={want} onChange={(e) => setWant(e.target.value)} maxLength={21} autoComplete="off" />
        <BButton loading={busy} disabled={!want.trim()}><AtSign className="h-4 w-4" />Réserver</BButton>
      </div>
      <p className="text-xs text-slate-400">Définitif et public, un seul par compte. Coût : {fr(NAME_COST + fee)} NVC (frais réseau compris).</p>
      {err && <BError>{err}</BError>}
      {msg && <p role="status" className="text-sm text-emerald-700">{msg}</p>}
    </form>
  );
}

export default function Rib() {
  const me = useWallet().unlocked!.address;
  const { data } = useApi<AddressInfo>(`/address/${me}?limit=0`);
  const [holder, setHolder] = useHolder();
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(location.origin), []);
  const valid = (() => { try { return amount ? parseAmount(amount) > 0n : false; } catch { return false; } })();
  // Lien web : scanné avec l'appareil photo, il ouvre directement le virement pré-rempli
  const q = new URLSearchParams({ to: data?.name ? `@${data.name}` : me });
  if (valid) q.set('amount', amount.trim());
  if (memo.trim()) q.set('memo', memo.trim().slice(0, 140));
  const link = `${origin}/banque/virement?${q}`;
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
            {data?.name && <div><dt className="text-slate-500">Pseudo</dt><dd className="text-base font-semibold text-[#1e2a5a]">@{data.name}</dd></div>}
            <div><dt className="text-slate-500">Numéro de compte</dt>
              <dd className="flex items-center gap-1 font-mono text-base font-semibold tracking-wide text-slate-900">{accountNumber(me)}<span className="text-slate-500 print:hidden"><CopyButton text={me} className="text-slate-500 hover:bg-slate-100 hover:text-slate-900" /></span></dd>
              <dd className="mt-1 break-all font-mono text-xs text-slate-400">{me}</dd></div>
            <div><dt className="text-slate-500">Devise</dt><dd className="font-semibold">NovaCoin (NVC)</dd></div>
          </dl>
          <div className="mt-6 flex items-center gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-2">{origin && <QRCodeSVG value={link} size={150} level="M" />}</div>
            <p className="text-sm text-slate-500">Scannez ce QR code avec l’appareil photo : le virement s’ouvre déjà rempli{valid ? ` (${amount} NVC)` : ''}{memo.trim() ? `, libellé « ${memo.trim()} »` : ''}.</p>
          </div>
        </BCard>
        <BCard className="space-y-4 print:hidden">
          {data && <Pseudo me={me} name={data.name} />}
          <div className="border-t border-slate-100 pt-4"><label htmlFor="amt" className={bLabel}>Demander un montant (facultatif)</label>
            <input id="amt" className={bInput} inputMode="decimal" placeholder="0,00 NVC" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div><label htmlFor="memo" className={bLabel}>Motif (facultatif)</label>
            <input id="memo" className={bInput} maxLength={140} placeholder="Ex. : Pizza de vendredi" value={memo} onChange={(e) => setMemo(e.target.value)} /></div>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={link} label="Copier le lien de paiement" className="text-slate-500 hover:bg-slate-100 hover:text-slate-900" />
            <BButton variant="ghost" onClick={() => window.print()}><Printer className="h-4 w-4" />Imprimer le RIB</BButton>
          </div>
          <div><label htmlFor="holder" className={bLabel}>Nom du titulaire affiché</label>
            <input id="holder" className={bInput} value={holder} onChange={(e) => setHolder(e.target.value)} placeholder="Votre nom" maxLength={60} />
            <p className="mt-1 text-xs text-slate-400">Enregistré sur cet appareil uniquement, jamais sur la blockchain.</p></div>
        </BCard>
      </div>
    </div>
  );
}
