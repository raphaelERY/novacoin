'use client';
import { useState } from 'react';
import { Eye, Globe, Lock, Network, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { formatAmount } from '@nova/shared';
import { api, apiBase, post, setApiBase, useApi, type Info, type Peer } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { Badge, Button, Card, CopyButton, ErrorBox, PageHeader, formatNumber, short } from '@/components/ui';

function Section({ icon: Icon, title, children }: { icon: typeof Globe; title: string; children: React.ReactNode }) {
  return <Card><h3 className="mb-4 flex items-center gap-2 font-semibold"><Icon className="h-4 w-4 text-violet-300" />{title}</h3>{children}</Card>;
}

function AdminSection() {
  const session = useApi<{ configured: boolean; admin: boolean }>('/admin/session');
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await fn(); await session.reload(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  if (!session.data?.configured) return null;
  return (
    <div className="mt-4 border-t border-white/5 pt-4">
      <label className="label">Administration du nœud</label>
      {session.data.admin ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="green">Connecté en administrateur</Badge>
          <Button variant="ghost" className="py-1.5" loading={busy} onClick={() => act(() => post('/admin/logout', {}))}>Se déconnecter</Button>
          <Button variant="danger" className="py-1.5" loading={busy} onClick={() => confirm('Fermer toutes les sessions admin sur tous les appareils ?') && act(() => post('/admin/logout-all', {}))}>Déconnecter tous les appareils</Button>
        </div>
      ) : (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void act(async () => { await post('/admin/login', { password: pw, code }); setPw(''); setCode(''); }); }}>
          <input type="password" className="input" autoComplete="current-password" placeholder="Mot de passe administrateur" value={pw} onChange={(e) => setPw(e.target.value)} />
          <div className="flex gap-2">
            <input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="Code 2FA (6 chiffres)" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            <Button loading={busy} disabled={!pw || code.length !== 6}>Connexion</Button>
          </div>
        </form>
      )}
      {err && <div className="mt-2"><ErrorBox>{err}</ErrorBox></div>}
    </div>
  );
}

function NodeSection() {
  const [url, setUrl] = useState(apiBase());
  const info = useApi<Info>('/info');
  const [validation, setValidation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const i = info.data;
  return (
    <Section icon={Globe} title="Nœud">
      <label className="label">URL de l’API</label>
      <div className="flex gap-2"><input className="input font-mono" value={url} onChange={(e) => setUrl(e.target.value)} />
        <Button variant="ghost" onClick={() => { setApiBase(url); location.reload(); }}>Appliquer</Button></div>
      <button className="mt-1 text-xs text-slate-500 hover:text-white" onClick={() => { setApiBase(null); location.reload(); }}>Réinitialiser</button>
      <AdminSection />
      {info.error && <div className="mt-3"><ErrorBox>{info.error}</ErrorBox></div>}
      {i && (
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          {[['Réseau', `${i.name} (${i.symbol})`], ['Hauteur', formatNumber(i.height)], ['Genesis', short(i.genesisHash, 8)], ['Récompense actuelle', `${formatAmount(i.reward)} NVC`],
            ['Prochain halving', `bloc ${formatNumber(i.nextHalving)}`], ['Offre maximale', `${formatAmount(i.maxSupply, 0)} NVC`], ['Temps cible', `${i.config.targetBlockTime} s`], ['Frais minimum', `${formatAmount(String(i.config.minFee))} NVC`], ['Décimales', i.decimals]]
            .map(([k, v]) => (<div key={String(k)}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-medium">{v}</dd></div>))}
        </dl>
      )}
      <div className="mt-4 flex items-center gap-3">
        <Button variant="ghost" loading={busy} onClick={async () => {
          setBusy(true);
          try { const r = await api<{ valid: boolean; error?: string; height?: number }>('/chain/validate'); setValidation(r.valid ? `Chaîne valide (${r.height} blocs revérifiés)` : `Invalide : ${r.error}`); }
          catch (e) { setValidation((e as Error).message); } finally { setBusy(false); }
        }}><ShieldCheck className="h-4 w-4" />Vérifier toute la chaîne</Button>
        {validation && <span className="text-sm text-slate-300">{validation}</span>}
      </div>
    </Section>
  );
}

function PeersSection() {
  const peers = useApi<{ peers: Peer[] }>('/network/peers');
  const [url, setUrl] = useState('');
  const [err, setErr] = useState('');
  return (
    <Section icon={Network} title="Réseau P2P">
      <form className="flex gap-2" onSubmit={async (e) => {
        e.preventDefault(); setErr('');
        try { await post('/network/peers', { url: url.trim() }); setUrl(''); setTimeout(peers.reload, 800); } catch (x) { setErr((x as Error).message); }
      }}>
        <input className="input font-mono" placeholder="ws://192.168.1.20:4000/p2p" value={url} onChange={(e) => setUrl(e.target.value)} />
        <Button disabled={!url.trim()}>Connecter</Button>
      </form>
      {err && <div className="mt-2"><ErrorBox>{err}</ErrorBox></div>}
      <ul className="mt-3 divide-y divide-white/5 text-sm">
        {peers.data?.peers.length ? peers.data.peers.map((p, i) => (
          <li key={i} className="flex items-center justify-between py-2"><span className="font-mono text-xs">{p.url ?? p.remote}</span>
            <span className="flex gap-2"><Badge>{p.inbound ? 'entrant' : 'sortant'}</Badge><Badge tone={p.connected ? 'green' : 'amber'}>#{p.height}</Badge></span></li>
        )) : <li className="py-3 text-slate-500">Aucun pair connecté (nœud isolé)</li>}
      </ul>
      <button className="mt-2 text-xs text-slate-500 hover:text-white" onClick={peers.reload}>Actualiser</button>
    </Section>
  );
}

function WalletSection() {
  const w = useWallet();
  const [pw, setPw] = useState('');
  const [secret, setSecret] = useState<{ privateKey: string; mnemonic?: string } | null>(null);
  const [err, setErr] = useState('');
  const [confirmDelete, setConfirmDelete] = useState('');
  if (!w.address) return <Section icon={ShieldAlert} title="Wallet"><p className="text-sm text-slate-400">Aucun wallet sur cet appareil. Allez dans Wallet pour en créer ou importer un.</p></Section>;
  return (
    <Section icon={ShieldAlert} title="Wallet & sécurité">
      <div className="flex items-center gap-1 font-mono text-xs text-slate-300">{w.address}<CopyButton text={w.address} /></div>
      <div className="mt-2 flex items-center gap-2 text-sm">Statut : {w.unlocked ? <Badge tone="violet">Déverrouillé</Badge> : <Badge>Verrouillé</Badge>}
        {w.unlocked && <Button variant="ghost" className="py-1.5" onClick={w.lock}><Lock className="h-3.5 w-3.5" />Verrouiller</Button>}</div>

      <div className="mt-5 border-t border-white/5 pt-4">
        <label className="label">Exporter la phrase / clé privée</label>
        {!secret ? (
          <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); setErr(''); try { setSecret(await w.reveal(pw)); setPw(''); } catch (x) { setErr((x as Error).message); } }}>
            <input type="password" className="input" placeholder="Mot de passe" value={pw} onChange={(e) => setPw(e.target.value)} />
            <Button variant="ghost" disabled={!pw}><Eye className="h-4 w-4" />Révéler</Button>
          </form>
        ) : (
          <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
            <p className="text-amber-200">Ne partagez jamais ces informations. Toute personne qui les possède contrôle vos fonds.</p>
            {secret.mnemonic && <div><div className="text-slate-400">Phrase de récupération</div><div className="flex items-start gap-1 font-mono">{secret.mnemonic}<CopyButton text={secret.mnemonic} /></div></div>}
            <div><div className="text-slate-400">Clé privée</div><div className="mono flex items-start gap-1">{secret.privateKey}<CopyButton text={secret.privateKey} /></div></div>
            <Button variant="ghost" className="py-1.5" onClick={() => setSecret(null)}>Masquer</Button>
          </div>
        )}
        {err && <div className="mt-2"><ErrorBox>{err}</ErrorBox></div>}
      </div>

      <div className="mt-5 border-t border-white/5 pt-4">
        <label className="label text-rose-300">Supprimer le wallet de cet appareil</label>
        <p className="mb-2 text-xs text-slate-500">Sans votre phrase de récupération, les fonds seront perdus. Tapez SUPPRIMER pour confirmer.</p>
        <div className="flex gap-2"><input className="input" value={confirmDelete} onChange={(e) => setConfirmDelete(e.target.value)} placeholder="SUPPRIMER" />
          <Button variant="danger" disabled={confirmDelete !== 'SUPPRIMER'} onClick={() => { w.remove(); setConfirmDelete(''); setSecret(null); }}><Trash2 className="h-4 w-4" />Supprimer</Button></div>
      </div>
    </Section>
  );
}

export default function SettingsPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Paramètres" subtitle="Nœud, réseau et gestion du wallet" />
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
        NovaCoin est une blockchain <strong>expérimentale</strong> qui n’a fait l’objet d’aucun audit de sécurité indépendant. Ne l’utilisez pas pour stocker ou échanger une valeur réelle.
      </div>
      <div className="grid gap-4 lg:grid-cols-2"><NodeSection /><PeersSection /></div>
      <WalletSection />
    </div>
  );
}
