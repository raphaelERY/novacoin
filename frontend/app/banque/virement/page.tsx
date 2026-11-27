'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Clock } from 'lucide-react';
import { isValidAddress, parseAmount, signTransaction } from '@nova/shared';
import { api, post, useApi, type AddressInfo, type Info, type TxView } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { fr, useBeneficiaries, useResolved } from '@/lib/bank';
import { BButton, BCard, BError, Money, bInput, bLabel } from '@/components/bank';

function Receipt({ hash, onNew }: { hash: string; onNew: () => void }) {
  const { data: t } = useApi<TxView>(`/transactions/${hash}`);
  const done = t?.status === 'confirmed';
  return (
    <BCard className="mx-auto max-w-lg text-center">
      {done ? <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" /> : <Clock className="mx-auto h-14 w-14 animate-pulse text-amber-500" />}
      <h1 className="mt-3 text-xl font-bold">{done ? 'Virement effectué' : 'Virement en cours de traitement'}</h1>
      <p className="mt-1 text-sm text-neutral-400">{done ? `Confirmé dans le bloc #${t?.blockHeight}.` : 'Il sera confirmé dans quelques secondes.'}</p>
      {t && (
        <dl className="mt-5 space-y-2 rounded-xl bg-white/[0.04] p-4 text-left text-sm">
          <div className="flex justify-between gap-4"><dt className="text-neutral-400">Montant</dt><dd className="font-semibold"><Money units={t.amount} /></dd></div>
          <div className="flex justify-between gap-4"><dt className="text-neutral-400">Frais</dt><dd><Money units={t.fee} /></dd></div>
          {t.memo && <div className="flex justify-between gap-4"><dt className="text-neutral-400">Libellé</dt><dd className="text-right">{t.memo}</dd></div>}
          <div className="flex justify-between gap-4"><dt className="text-neutral-400">Bénéficiaire</dt><dd className="break-all text-right font-mono text-xs">{t.to}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-neutral-400">Référence</dt><dd className="break-all text-right font-mono text-xs">{t.hash}</dd></div>
        </dl>
      )}
      <div className="mt-5 flex justify-center gap-2 print:hidden">
        <BButton variant="ghost" onClick={() => window.print()}>Imprimer l’avis</BButton>
        <BButton onClick={onNew}>Nouveau virement</BButton>
      </div>
    </BCard>
  );
}

export default function Transfer() {
  const kp = useWallet().unlocked!;
  const info = useApi<Info>('/info');
  const me = useApi<AddressInfo>(`/address/${kp.address}?limit=1`);
  const [ben, setBen] = useBeneficiaries();
  const minFee = BigInt(info.data?.config.minFee ?? 1000);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [fee, setFee] = useState('');
  const [saveAs, setSaveAs] = useState('');
  const [review, setReview] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  // pré-remplissage depuis Bénéficiaires ou un lien de paiement (?to=nvc…|@pseudo&amount=…&memo=…)
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get('to')) setTo(q.get('to')!);
    if (q.get('amount')) setAmount(q.get('amount')!.slice(0, 30));
    if (q.get('memo')) setMemo(q.get('memo')!.slice(0, 140));
  }, []);

  const parse = (s: string, d: bigint) => { try { return s ? parseAmount(s) : d; } catch { return -1n; } };
  const amountU = parse(amount, 0n), feeU = parse(fee, minFee);
  const spendable = BigInt(me.data?.spendable ?? '0');
  const who = useResolved(to);
  const dest = who.address;
  const known = ben.find((b) => b.address === dest);

  const check = () => {
    if (who.name && !dest) return who.error || `Pseudo @${who.name} introuvable`;
    if (!isValidAddress(dest)) return 'Numéro de compte du bénéficiaire invalide';
    if (dest === kp.address) return 'Vous ne pouvez pas faire un virement vers votre propre compte';
    if (amountU <= 0n) return 'Montant invalide';
    if (feeU < minFee) return `Frais minimum : ${fr(minFee)} NVC`;
    if (amountU + feeU > spendable) return 'Solde disponible insuffisant';
    if (memo.trim().length > 140) return 'Libellé : 140 caractères maximum';
    return '';
  };

  const submit = async () => {
    setBusy(true); setErr('');
    try {
      const { nextNonce } = await api<AddressInfo>(`/address/${kp.address}?limit=0`);
      const tx = signTransaction({ from: kp.address, to: dest, amount: amountU.toString(), fee: feeU.toString(), nonce: nextNonce, timestamp: Date.now(), memo: memo.trim() }, kp.privateKey);
      const r = await post<{ hash: string }>('/transactions', tx);
      if (saveAs.trim() && !known) setBen([...ben, { name: saveAs.trim(), address: dest }]);
      setSent(r.hash); setReview(false);
    } catch (e) { setErr((e as Error).message); setReview(false); } finally { setBusy(false); }
  };

  if (sent) return <Receipt hash={sent} onNew={() => { setSent(null); setTo(''); setAmount(''); setMemo(''); setFee(''); setSaveAs(''); }} />;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-bold">Nouveau virement</h1>
      <BCard>
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); const m = check(); setErr(m); if (!m) setReview(true); }}>
          <div className="flex items-center justify-between rounded-xl bg-white/[0.04] px-4 py-3 text-sm">
            <span className="text-neutral-400">Compte à débiter — disponible</span><Money units={spendable} className="font-semibold" />
          </div>
          <div>
            <label htmlFor="to" className={bLabel}>Bénéficiaire</label>
            {ben.length > 0 && (
              <select className={`${bInput} mb-2`} value={known ? dest : ''} onChange={(e) => setTo(e.target.value)} aria-label="Choisir un bénéficiaire enregistré">
                <option value="">— Choisir un bénéficiaire enregistré —</option>
                {ben.map((b) => <option key={b.address} value={b.address}>{b.name}</option>)}
              </select>
            )}
            <input id="to" className={`${bInput} font-mono`} placeholder="@pseudo ou numéro de compte nvc…" value={to} onChange={(e) => setTo(e.target.value)} autoComplete="off" />
            {known && <p className="mt-1 text-xs text-emerald-400">Bénéficiaire : {known.name}</p>}
            {who.name && dest && <p className="mt-1 break-all text-xs text-emerald-400">@{who.name} → <span className="font-mono">{dest}</span></p>}
            {who.name && !dest && who.error && <p className="mt-1 text-xs text-rose-400">{who.error}</p>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label htmlFor="amount" className={bLabel}>Montant (NVC)</label><input id="amount" className={bInput} inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div><label htmlFor="fee" className={bLabel}>Frais réseau (NVC)</label><input id="fee" className={bInput} inputMode="decimal" placeholder={fr(minFee)} value={fee} onChange={(e) => setFee(e.target.value)} /></div>
          </div>
          <div>
            <label htmlFor="memo" className={bLabel}>Libellé <span className="font-normal text-neutral-500">(facultatif, visible publiquement)</span></label>
            <input id="memo" className={bInput} maxLength={140} placeholder="Ex. : Remboursement restaurant" value={memo} onChange={(e) => setMemo(e.target.value)} />
          </div>
          {!known && isValidAddress(dest) && (
            <div><label htmlFor="save" className={bLabel}>Enregistrer ce bénéficiaire <span className="font-normal text-neutral-500">(facultatif)</span></label>
              <input id="save" className={bInput} placeholder="Nom du bénéficiaire" value={saveAs} onChange={(e) => setSaveAs(e.target.value)} /></div>
          )}
          {err && <BError>{err}</BError>}
          <BButton className="w-full py-3">Continuer</BButton>
        </form>
      </BCard>

      {review && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={() => !busy && setReview(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="confirm-title" className="w-full max-w-md rounded-3xl border border-white/10 bg-[#1a1a1a] p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 id="confirm-title" className="text-lg font-bold">Confirmer le virement</h2>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-4"><dt className="text-neutral-400">Bénéficiaire</dt><dd className="text-right">{known?.name ?? (saveAs.trim() || (who.name ? `@${who.name}` : ''))} <span className="block break-all font-mono text-xs text-neutral-400">{dest}</span></dd></div>
              <div className="flex justify-between"><dt className="text-neutral-400">Montant</dt><dd className="font-semibold"><Money units={amountU} /></dd></div>
              <div className="flex justify-between"><dt className="text-neutral-400">Frais</dt><dd><Money units={feeU} /></dd></div>
              {memo.trim() && <div className="flex justify-between gap-4"><dt className="text-neutral-400">Libellé</dt><dd className="text-right">{memo.trim()}</dd></div>}
              <div className="flex justify-between border-t border-white/10 pt-2"><dt className="font-medium">Total débité</dt><dd className="font-bold"><Money units={amountU + feeU} /></dd></div>
            </dl>
            <p className="mt-3 text-xs text-neutral-400">Un virement NovaCoin est irrévocable une fois confirmé. Il est signé sur votre appareil.</p>
            <div className="mt-5 flex gap-2"><BButton variant="ghost" className="flex-1" disabled={busy} onClick={() => setReview(false)}>Annuler</BButton><BButton className="flex-1" loading={busy} onClick={submit}>Valider le virement</BButton></div>
          </div>
        </div>
      )}
      <p className="text-center text-xs text-neutral-500">Besoin de recevoir des NVC ? <Link href="/banque/rib" className="underline">Partagez votre RIB</Link>.</p>
    </div>
  );
}
