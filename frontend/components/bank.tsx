'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDownLeft, ArrowLeftRight, FileText, Gem, Landmark, Loader2, LogOut, ShieldCheck, Users, X, CreditCard } from 'lucide-react';
import { useApi, type AddressInfo } from '@/lib/api';
import { useLive } from '@/lib/live';
import { useWallet } from '@/lib/wallet';
import { fr, useBeneficiaries, useHolder } from '@/lib/bank';

export function BCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm ${className}`}>{children}</div>;
}

export function BButton({ variant = 'primary', loading, children, className = '', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger'; loading?: boolean }) {
  const v = {
    primary: 'bg-[#1e2a5a] text-white hover:bg-[#28376f]',
    ghost: 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
    danger: 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100',
  }[variant];
  return (
    <button {...p} disabled={p.disabled || loading} className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${v} ${className}`}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}{children}
    </button>
  );
}

export const bInput = 'w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#1e2a5a] focus:ring-2 focus:ring-[#1e2a5a]/15';
export const bLabel = 'mb-1.5 block text-sm font-medium text-slate-700';

export const Money = ({ units, className = '', sign = false }: { units: bigint | string; className?: string; sign?: boolean }) => {
  const v = BigInt(units);
  return <span className={`tabular-nums ${className}`}>{sign && v > 0n ? '+' : ''}{fr(v)}&nbsp;NVC</span>;
};

export const BError = ({ children }: { children: ReactNode }) => <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{children}</div>;

const TABS = [
  { href: '/banque', label: 'Mes comptes', icon: Landmark },
  { href: '/banque/virement', label: 'Virement', icon: ArrowLeftRight },
  { href: '/banque/beneficiaires', label: 'Bénéficiaires', icon: Users },
  { href: '/banque/releves', label: 'Relevés', icon: FileText },
  { href: '/banque/rib', label: 'RIB', icon: CreditCard },
  { href: '/nft', label: 'NFT', icon: Gem },
];

/** Connexion à l'espace client : le mot de passe déchiffre la clé du wallet dans le navigateur. */
function Login() {
  const w = useWallet();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!w.ready) return null;
  if (!w.address) return (
    <BCard className="mx-auto max-w-md text-center">
      <Landmark className="mx-auto h-10 w-10 text-[#1e2a5a]" />
      <h1 className="mt-3 text-xl font-bold">Ouvrir un compte NovaCoin</h1>
      <p className="mt-2 text-sm text-slate-500">Votre compte est créé et sécurisé dans ce navigateur : vos clés ne quittent jamais votre appareil.</p>
      <Link href="/wallet" className="mt-5 inline-flex rounded-xl bg-[#1e2a5a] px-5 py-3 text-sm font-semibold text-white hover:bg-[#28376f]">Ouvrir mon compte</Link>
      <p className="mt-3 text-xs text-slate-400">Une fois le compte créé, revenez sur cette page.</p>
    </BCard>
  );
  return (
    <BCard className="mx-auto max-w-md">
      <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { await w.unlock(pw); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } }} className="space-y-4">
        <div className="text-center">
          <ShieldCheck className="mx-auto h-10 w-10 text-[#1e2a5a]" />
          <h1 className="mt-3 text-xl font-bold">Espace client</h1>
          <p className="mt-1 font-mono text-xs text-slate-500">Compte {w.address.slice(0, 10)}…{w.address.slice(-6)}</p>
        </div>
        <div><label htmlFor="pw" className={bLabel}>Mot de passe</label><input id="pw" type="password" autoFocus className={bInput} value={pw} onChange={(e) => setPw(e.target.value)} /></div>
        {err && <BError>{err}</BError>}
        <BButton className="w-full py-3" loading={busy} disabled={!pw}>Se connecter</BButton>
      </form>
    </BCard>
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
          className="fixed right-4 top-20 z-50 flex items-center gap-3 rounded-2xl border border-emerald-200 bg-white p-4 shadow-lg">
          <div className="grid h-10 w-10 place-items-center rounded-full bg-emerald-50"><ArrowDownLeft className="h-5 w-5 text-emerald-600" /></div>
          <div><div className="text-sm font-semibold">Virement reçu</div><div className="text-sm text-slate-600"><Money units={toast.amount} className="font-semibold text-emerald-700" /> de {toast.from}</div></div>
          <button onClick={() => setToast(null)} aria-label="Fermer" className="ml-2 text-slate-400 hover:text-slate-600"><X className="h-4 w-4" /></button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function BankShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const w = useWallet();
  const { connected } = useLive();
  const [holder] = useHolder();
  const active = (h: string) => (h === '/banque' ? path === h : path.startsWith(h));
  return (
    <div className="min-h-screen bg-[#f4f6fb] text-slate-900 print:bg-white">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link href="/banque" className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-violet-600 to-[#1e2a5a] font-black text-white">N</div>
            <div className="leading-tight"><div className="font-bold">NovaCoin <span className="font-medium text-slate-500">Banque</span></div><div className="text-[11px] text-slate-400">Comptes en NVC</div></div>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <span className={`hidden items-center gap-1.5 sm:flex ${connected ? 'text-emerald-600' : 'text-rose-600'}`}><span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-rose-500'}`} />{connected ? 'Réseau connecté' : 'Réseau hors ligne'}</span>
            {w.unlocked && <>
              <span className="hidden font-medium md:inline">{holder || 'Mon espace'}</span>
              <BButton variant="ghost" className="py-2" onClick={w.lock}><LogOut className="h-4 w-4" /><span className="hidden sm:inline">Déconnexion</span></BButton>
            </>}
            <Link href="/" className="hidden text-xs text-slate-400 hover:text-slate-600 lg:inline">Wallet avancé</Link>
          </div>
        </div>
        {w.unlocked && (
          <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4" aria-label="Banque">
            {TABS.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} className={`flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-sm font-medium transition ${active(href) ? 'border-[#1e2a5a] text-[#1e2a5a]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
                <Icon className="h-4 w-4" />{label}
              </Link>
            ))}
          </nav>
        )}
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        {w.unlocked ? <>{children}<IncomingToast me={w.unlocked.address} /></> : <div className="py-10"><Login /></div>}
      </main>
      <footer className="mx-auto max-w-6xl px-4 pb-8 text-xs text-slate-400 print:hidden">
        NovaCoin est une blockchain expérimentale non auditée. Les NVC ne sont pas une monnaie légale et ne sont couverts par aucune garantie des dépôts. <Link href="/livre-blanc" className="underline">Livre blanc</Link> · <Link href="/transparence" className="underline">Transparence</Link>
      </footer>
    </div>
  );
}
