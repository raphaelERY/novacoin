'use client';
import { useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { KeyRound, Lock, Plus, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { newMnemonic } from '@nova/shared';
import { useWallet } from '@/lib/wallet';
import { Button, Card, CopyButton, ErrorBox, Spinner } from './ui';

/**
 * Affiche `children` seulement si un wallet existe (et est déverrouillé si `requireUnlock`).
 * Sinon propose création / import / déverrouillage.
 */
export function WalletGate({ children, requireUnlock = false }: { children: ReactNode; requireUnlock?: boolean }) {
  const w = useWallet();
  if (!w.ready) return <Spinner />;
  if (!w.address) return <Onboarding />;
  if (requireUnlock && !w.unlocked) return <Unlock />;
  return <>{children}</>;
}

function Unlock() {
  const w = useWallet();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Card className="mx-auto max-w-md">
      <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr('');
        try { await w.unlock(pw); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
      }} className="space-y-4">
        <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-nova-violet/15"><Lock className="h-5 w-5 text-violet-300" /></div>
          <div><h2 className="font-semibold">Wallet verrouillé</h2><p className="text-xs text-slate-400">Déverrouillez pour signer des transactions.</p></div></div>
        <input type="password" autoFocus className="input" placeholder="Mot de passe" value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <ErrorBox>{err}</ErrorBox>}
        <Button className="w-full" loading={busy} disabled={!pw}>Déverrouiller</Button>
      </form>
    </Card>
  );
}

type Mode = 'menu' | 'create' | 'mnemonic' | 'key';

export function Onboarding() {
  const w = useWallet();
  const [mode, setMode] = useState<Mode>('menu');
  const [mnemonic, setMnemonic] = useState('');
  const [secret, setSecret] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr('');
    if (pw !== pw2) return setErr('Les mots de passe ne correspondent pas');
    setBusy(true);
    try {
      if (mode === 'create') await w.create(mnemonic, pw);
      else if (mode === 'mnemonic') await w.create(secret, pw);
      else await w.importPrivateKey(secret, pw);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  if (mode === 'menu') {
    const opts = [
      { m: 'create' as const, icon: Plus, t: 'Créer un wallet', d: 'Nouvelle phrase de récupération de 12 mots' },
      { m: 'mnemonic' as const, icon: RefreshCw, t: 'Importer une phrase', d: 'Restaurer depuis 12 mots' },
      { m: 'key' as const, icon: KeyRound, t: 'Importer une clé privée', d: 'Clé ed25519 en hexadécimal' },
    ];
    return (
      <div className="mx-auto max-w-2xl">
        <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="mb-8 text-center">
          <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-nova-violet to-nova-blue shadow-xl shadow-nova-violet/30"><Sparkles className="h-8 w-8" /></div>
          <h2 className="text-2xl font-bold">Bienvenue sur <span className="gradient-text">NovaCoin</span></h2>
          <p className="mt-2 text-sm text-slate-400">Vos clés sont générées et chiffrées dans ce navigateur. Elles ne quittent jamais votre appareil.</p>
        </motion.div>
        <div className="grid gap-3 sm:grid-cols-3">
          {opts.map((o, i) => (
            <motion.button key={o.m} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i }}
              onClick={() => { setMode(o.m); if (o.m === 'create') setMnemonic(newMnemonic()); }}
              className="card p-5 text-left transition hover:border-nova-violet/40 hover:bg-ink-800">
              <o.icon className="mb-3 h-6 w-6 text-violet-300" />
              <div className="font-semibold">{o.t}</div>
              <div className="mt-1 text-xs text-slate-400">{o.d}</div>
            </motion.button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <Card className="mx-auto max-w-xl">
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-4">
        <h2 className="text-lg font-semibold">{{ create: 'Nouveau wallet', mnemonic: 'Importer une phrase', key: 'Importer une clé privée' }[mode]}</h2>
        {mode === 'create' && (
          <>
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              Notez ces 12 mots dans l’ordre et gardez-les hors ligne. Ils sont le seul moyen de restaurer votre wallet.
            </div>
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-ink-800 p-3">
              {mnemonic.split(' ').map((word, i) => (
                <div key={i} className="rounded-lg bg-ink-900 px-2 py-1.5 font-mono text-sm"><span className="mr-1 text-slate-500">{i + 1}.</span>{word}</div>
              ))}
            </div>
            <div className="flex items-center justify-between">
              <CopyButton text={mnemonic} label="Copier" />
              <button type="button" className="text-xs text-slate-400 hover:text-white" onClick={() => setMnemonic(newMnemonic())}>Régénérer</button>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="accent-violet-500" /> J’ai sauvegardé ma phrase de récupération</label>
          </>
        )}
        {mode === 'mnemonic' && <textarea className="input min-h-24 font-mono" placeholder="mot1 mot2 … mot12" value={secret} onChange={(e) => setSecret(e.target.value)} />}
        {mode === 'key' && <input className="input font-mono" placeholder="64 caractères hexadécimaux" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" />}
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className="label">Mot de passe local</label><input type="password" className="input" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="12 caractères min., une phrase est idéale" autoComplete="new-password" maxLength={1024} /></div>
          <div><label className="label">Confirmation</label><input type="password" className="input" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-slate-500"><ShieldCheck className="h-3.5 w-3.5" /> Chiffrement local AES-256-GCM, clé dérivée par Argon2id. Mots de passe faibles ou ayant fuité refusés.</p>
        {err && <ErrorBox>{err}</ErrorBox>}
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={() => { setMode('menu'); setErr(''); setSecret(''); }}>Retour</Button>
          <Button className="flex-1" loading={busy} disabled={!pw || (mode === 'create' ? !saved : !secret.trim())}>
            {mode === 'create' ? 'Créer le wallet' : 'Importer'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
