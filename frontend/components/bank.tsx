'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDownLeft, ArrowLeftRight, FileText, House, Landmark, Loader2, LogOut, ShieldCheck, User, Users, X } from 'lucide-react';
import { useApi, type AddressInfo } from '@/lib/api';
import { useLive } from '@/lib/live';
import { useWallet } from '@/lib/wallet';
import { fr, useBeneficiaries } from '@/lib/bank';

export function BCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`min-w-0 rounded-3xl border border-white/[0.07] bg-[#1a1a1a] p-5 ${className}`}>{children}</div>;
}

export function BButton({ variant = 'primary', loading, children, className = '', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger'; loading?: boolean }) {
  const v = {
    primary: 'bg-white text-black hover:bg-neutral-200',
    ghost: 'border border-white/15 bg-transparent text-white hover:bg-white/5',
    danger: 'border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20',
  }[variant];
  return (
    <button {...p} disabled={p.disabled || loading} className={`inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-40 ${v} ${className}`}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}{children}
    </button>
  );
}

export const bInput = 'w-full rounded-2xl border border-white/10 bg-[#111] px-4 py-3 text-sm text-white outline-none transition placeholder:text-neutral-500 focus:border-white/40 focus:ring-2 focus:ring-white/10';
export const bLabel = 'mb-1.5 block text-sm font-medium text-neutral-300';

export const Money = ({ units, className = '', sign = false }: { units: bigint | string; className?: string; sign?: boolean }) => {
  const v = BigInt(units);
  return <span className={`tabular-nums ${className}`}>{sign && v > 0n ? '+' : ''}{fr(v)}&nbsp;NVC</span>;
};

export const BError = ({ children }: { children: ReactNode }) => <div role="alert" className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">{children}</div>;

/** Logo texte de la banque. */
export const NovaLogo = ({ className = '' }: { className?: string }) => (
  <span className={`font-serif font-light tracking-[0.45em] ${className}`} style={{ fontFamily: 'Didot, "Bodoni 72", "Playfair Display", Georgia, "Times New Roman", serif' }}>NOVA</span>
);

// Mobile : barre d'onglets en bas ; ordinateur : la même navigation sous le logo (+ Bénéficiaires)
const TABS = [
  { href: '/banque', label: 'Accueil', icon: House },
  { href: '/banque/releves', label: 'Comptes', icon: FileText },
  { href: '/banque/virement', label: 'Virement', icon: ArrowLeftRight },
  { href: '/banque/beneficiaires', label: 'Bénéficiaires', icon: Users, desktop: true },
  { href: '/banque/rib', label: 'Profil', icon: User },
];

/** Connexion à l'espace client : le mot de passe déchiffre la clé du wallet dans le navigateur. */
function Login() {
  const w = useWallet();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!w.ready) return null;
  if (!w.address) return (
    <BCard className="mx-auto max-w-md p-8 text-center">
      <Landmark className="mx-auto h-9 w-9 text-white" />
      <h1 className="mt-4 text-xl font-semibold">Ouvrir un compte NovaCoin</h1>
      <p className="mt-2 text-sm text-neutral-400">Votre compte est créé et sécurisé dans ce navigateur : vos clés ne quittent jamais votre appareil.</p>
      <Link href="/wallet" className="mt-6 inline-flex rounded-full bg-white px-6 py-3 text-sm font-semibold text-black hover:bg-neutral-200">Ouvrir mon compte</Link>
      <p className="mt-3 text-xs text-neutral-500">Une fois le compte créé, revenez sur cette page.</p>
    </BCard>
  );
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <BCard className="mx-auto max-w-md p-8">
        <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { await w.unlock(pw); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } }} className="space-y-5">
          <div className="text-center">
            <ShieldCheck className="mx-auto h-9 w-9 text-white" />
            <h1 className="mt-4 text-xl font-semibold">Espace client</h1>
            <p className="mt-1 font-mono text-xs text-neutral-500">Compte {w.address.slice(0, 10)}…{w.address.slice(-6)}</p>
          </div>
          <div><label htmlFor="pw" className={bLabel}>Mot de passe</label><input id="pw" type="password" autoFocus className={bInput} value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          {err && <BError>{err}</BError>}
          <BButton className="w-full py-3" loading={busy} disabled={!pw}>Se connecter</BButton>
        </form>
      </BCard>
    </motion.div>
  );
}

/** Affiche une notification quand un virement entrant est confirmé. */
function IncomingToast({ me }: { me: string }) {
  const { data } = useApi<AddressInfo>(`/address/${me}?limit=10`);
  const [ben] = useBeneficiaries();
  const seen = useRef<Set<string> | null>(null);
  const [toast, setToast] = useState<{ amount: string; from: string } | null>(null);
  useEffect(() => {
    if (!data) return;
    const incoming = data.transactions.filter((t) => t.to === me && t.from !== 'COINBASE');
    if (seen.current) {
      const fresh = incoming.find((t) => !seen.current!.has(t.hash));
      if (fresh) {
        setToast({ amount: fresh.amount, from: ben.find((b) => b.address === fresh.from)?.name ?? `${fresh.from.slice(0, 10)}…` });
        setTimeout(() => setToast(null), 6000);
      }
    }
    seen.current = new Set(incoming.map((t) => t.hash));
  }, [data, me, ben]);
  return (
    <AnimatePresence>
      {toast && (
        <motion.div role="status" initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
          className="fixed inset-x-4 top-4 z-50 mx-auto flex max-w-sm items-center gap-3 rounded-3xl border border-white/10 bg-[#1a1a1a] p-4 shadow-2xl">
          <div className="grid h-10 w-10 place-items-center rounded-full bg-emerald-500/15"><ArrowDownLeft className="h-5 w-5 text-emerald-400" /></div>
          <div className="min-w-0 flex-1"><div className="text-sm font-semibold">Virement reçu</div><div className="truncate text-sm text-neutral-400"><Money units={toast.amount} className="font-semibold text-emerald-400" /> de {toast.from}</div></div>
          <button onClick={() => setToast(null)} aria-label="Fermer" className="ml-2 text-neutral-500 hover:text-white"><X className="h-4 w-4" /></button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function BankShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const w = useWallet();
  const { connected } = useLive();
  const active = (h: string) => (h === '/banque' ? path === h : path.startsWith(h));
  return (
    <div className="bank min-h-screen overflow-x-clip bg-[#0a0a0a] text-white [color-scheme:dark]">
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#0a0a0a]/85 backdrop-blur print:hidden">
        <div className="mx-auto grid max-w-3xl grid-cols-[1fr_auto_1fr] items-center px-4 py-4">
          <span className="flex items-center gap-2 text-xs text-neutral-500" title={connected ? 'Réseau connecté' : 'Réseau hors ligne'}>
            <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-400' : 'bg-rose-500'}`} /><span className="hidden sm:inline">{connected ? 'Réseau connecté' : 'Hors ligne'}</span>
          </span>
          <Link href="/banque" aria-label="Accueil de la banque"><NovaLogo className="text-2xl" /></Link>
          <div className="flex justify-end">
            {w.unlocked
              ? <button onClick={w.lock} className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs text-neutral-400 hover:bg-white/5 hover:text-white"><LogOut className="h-4 w-4" /><span className="hidden sm:inline">Déconnexion</span></button>
              : <Link href="/" className="text-xs text-neutral-500 hover:text-white">Wallet avancé</Link>}
          </div>
        </div>
        {w.unlocked && (
          <nav className="mx-auto hidden max-w-3xl justify-center gap-1 px-4 pb-3 sm:flex" aria-label="Banque">
            {TABS.map(({ href, label }) => (
              <Link key={href} href={href} aria-current={active(href) ? 'page' : undefined}
                className={`rounded-full px-4 py-1.5 text-sm transition ${active(href) ? 'bg-white text-black' : 'text-neutral-400 hover:text-white'}`}>{label}</Link>
            ))}
          </nav>
        )}
      </header>
      <main className="mx-auto max-w-3xl px-4 py-6 sm:py-8">
        {w.unlocked ? <>{children}<IncomingToast me={w.unlocked.address} /></> : <div className="py-10"><Login /></div>}
      </main>
      {w.unlocked && (
        <nav aria-label="Navigation principale" className="fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.07] bg-[#0a0a0a]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden print:hidden">
          <div className="mx-auto grid max-w-md grid-cols-4">
            {TABS.filter((t) => !t.desktop).map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} aria-current={active(href) ? 'page' : undefined}
                className={`flex flex-col items-center gap-1 py-3 text-[11px] font-medium ${active(href) ? 'text-white' : 'text-neutral-500'}`}>
                <Icon className="h-5 w-5" />{label}
              </Link>
            ))}
          </div>
        </nav>
      )}
      <footer className="mx-auto max-w-3xl px-4 pb-28 text-xs text-neutral-600 sm:pb-8 print:hidden">
        NovaCoin est une blockchain expérimentale non auditée. Les NVC ne sont pas une monnaie légale et ne sont couverts par aucune garantie des dépôts. <Link href="/livre-blanc" className="underline">Livre blanc</Link> · <Link href="/transparence" className="underline">Transparence</Link> · <Link href="/reseau" className="underline">Réseau</Link> · <Link href="/bug-bounty" className="underline">Bug bounty</Link>
      </footer>
    </div>
  );
}
