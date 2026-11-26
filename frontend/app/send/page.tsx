'use client';
import { useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Send } from 'lucide-react';
import { formatAmount, isValidAddress, parseAmount, signTransaction } from '@nova/shared';
import { api, post, useApi, type AddressInfo, type Info } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { WalletGate } from '@/components/WalletGate';
import { Button, Card, ErrorBox, PageHeader, short } from '@/components/ui';

function SendForm() {
  const w = useWallet();
  const kp = w.unlocked!;
  const info = useApi<Info>('/info');
  const me = useApi<AddressInfo>(`/address/${kp.address}?limit=1`);
  const minFee = BigInt(info.data?.config.minFee ?? 1000);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [fee, setFee] = useState('');
  const [review, setReview] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  const feeUnits = (() => { try { return fee ? parseAmount(fee) : minFee; } catch { return -1n; } })();
  const amountUnits = (() => { try { return amount ? parseAmount(amount) : 0n; } catch { return -1n; } })();
  const spendable = BigInt(me.data?.spendable ?? '0');

  const check = () => {
    if (!isValidAddress(to.trim())) return 'Adresse destinataire invalide';
    if (to.trim() === kp.address) return 'Impossible d’envoyer à soi-même';
    if (amountUnits <= 0n) return 'Montant invalide';
    if (feeUnits < minFee) return `Frais minimum : ${formatAmount(minFee)} NVC`;
    if (amountUnits + feeUnits > spendable) return 'Solde disponible insuffisant';
    return '';
  };

  const submit = async () => {
    setBusy(true); setErr('');
    try {
      // nonce frais depuis le nœud, signature locale : seule la tx signée part au serveur
      const { nextNonce } = await api<AddressInfo>(`/address/${kp.address}?limit=0`);
      const tx = signTransaction({ from: kp.address, to: to.trim(), amount: amountUnits.toString(), fee: feeUnits.toString(), nonce: nextNonce, timestamp: Date.now() }, kp.privateKey);
      const r = await post<{ hash: string }>('/transactions', tx);
      setSent(r.hash); setReview(false); setTo(''); setAmount(''); setFee('');
    } catch (e) { setErr((e as Error).message); setReview(false); } finally { setBusy(false); }
  };

  if (sent) return (
    <Card className="mx-auto max-w-lg text-center">
      <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring' }}><CheckCircle2 className="mx-auto h-14 w-14 text-emerald-400" /></motion.div>
      <h2 className="mt-3 text-lg font-semibold">Transaction diffusée</h2>
      <p className="mt-1 text-sm text-slate-400">Elle sera confirmée dans le prochain bloc miné.</p>
      <Link href={`/explorer/tx/${sent}`} className="mono mt-3 block text-sm text-nova-cyan hover:underline">{sent}</Link>
      <Button className="mt-5" onClick={() => setSent(null)}>Nouvel envoi</Button>
    </Card>
  );

  return (
    <Card className="mx-auto max-w-lg">
      <form onSubmit={(e) => { e.preventDefault(); const m = check(); if (m) setErr(m); else { setErr(''); setReview(true); } }} className="space-y-4">
        <div className="flex items-center justify-between rounded-xl bg-ink-800 px-4 py-3 text-sm">
          <span className="text-slate-400">Disponible</span>
          <span className="font-semibold">{formatAmount(spendable)} NVC</span>
        </div>
        <div><label className="label">Destinataire</label><input className="input font-mono" placeholder="nvc…" value={to} onChange={(e) => setTo(e.target.value)} autoComplete="off" /></div>
        <div>
          <label className="label">Montant (NVC)</label>
          <div className="relative">
            <input className="input pr-16" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg bg-nova-violet/20 px-2 py-1 text-xs font-semibold text-violet-200 hover:bg-nova-violet/30"
              onClick={() => { const max = spendable - (feeUnits > 0n ? feeUnits : minFee); setAmount(max > 0n ? formatAmount(max).replace(/,/g, '') : '0'); }}>MAX</button>
          </div>
        </div>
        <div><label className="label">Frais (NVC)</label><input className="input" inputMode="decimal" placeholder={formatAmount(minFee)} value={fee} onChange={(e) => setFee(e.target.value)} />
          <p className="mt-1 text-xs text-slate-500">Minimum réseau : {formatAmount(minFee)} NVC. Des frais plus élevés sont minés en priorité.</p></div>
        {err && <ErrorBox>{err}</ErrorBox>}
        <Button className="w-full"><Send className="h-4 w-4" />Vérifier l’envoi</Button>
      </form>
      <AnimatePresence>
        {review && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => !busy && setReview(false)}>
            <motion.div initial={{ scale: 0.95, y: 10 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95 }} className="card w-full max-w-md space-y-3 p-6" onClick={(e) => e.stopPropagation()}>
              <h3 className="text-lg font-semibold">Confirmer la transaction</h3>
              {[['Vers', short(to.trim(), 12)], ['Montant', `${formatAmount(amountUnits)} NVC`], ['Frais', `${formatAmount(feeUnits)} NVC`], ['Total débité', `${formatAmount(amountUnits + feeUnits)} NVC`]].map(([k, v]) => (
                <div key={k} className="flex justify-between text-sm"><span className="text-slate-400">{k}</span><span className="font-mono">{v}</span></div>
              ))}
              <p className="text-xs text-slate-500">La transaction est signée localement avec votre clé ed25519.</p>
              <div className="flex gap-2 pt-2"><Button variant="ghost" className="flex-1" onClick={() => setReview(false)} disabled={busy}>Annuler</Button><Button className="flex-1" loading={busy} onClick={submit}>Signer et envoyer</Button></div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}

export default function SendPage() {
  return (<><PageHeader title="Envoyer des NVC" subtitle="Signature locale, diffusion sur le réseau P2P" /><WalletGate requireUnlock><SendForm /></WalletGate></>);
}
