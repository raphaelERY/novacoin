'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { ArrowDownToLine, Blocks, Eye, Globe, FileText, Landmark, LayoutDashboard, Pickaxe, Send, Settings, Wallet } from 'lucide-react';
import { useLive } from '@/lib/live';
import { useWallet } from '@/lib/wallet';
import { short } from './ui';

const NAV = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/wallet', label: 'Wallet', icon: Wallet },
  { href: '/send', label: 'Envoyer', icon: Send },
  { href: '/receive', label: 'Recevoir', icon: ArrowDownToLine },
  { href: '/mining', label: 'Minage', icon: Pickaxe },
  { href: '/explorer', label: 'Explorer', icon: Blocks },
  { href: '/reseau', label: 'Réseau', icon: Globe },
  { href: '/settings', label: 'Paramètres', icon: Settings },
  { href: '/banque', label: 'Banque', icon: Landmark },
  { href: '/livre-blanc', label: 'Livre blanc', icon: FileText },
  { href: '/transparence', label: 'Transparence', icon: Eye },
];

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <div className="relative grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-nova-violet to-nova-blue font-black shadow-lg shadow-nova-violet/30">N</div>
      <div className="leading-tight"><div className="font-bold">NovaCoin</div><div className="text-[10px] uppercase tracking-widest text-slate-400">NVC · testnet local</div></div>
    </Link>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { connected, mining } = useLive();
  const { address, unlocked } = useWallet();
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));
  if (path.startsWith('/banque') || path.startsWith('/nft')) return <>{children}</>; // banque et boutique NFT ont leur propre mise en page

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-white/5 bg-ink-950/60 p-5 backdrop-blur-xl lg:flex">
        <Logo />
        <nav className="mt-8 flex flex-1 flex-col gap-1">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} className={`relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${active(href) ? 'text-white' : 'text-slate-400 hover:bg-white/[0.04] hover:text-white'}`}>
              {active(href) && <motion.span layoutId="nav" className="absolute inset-0 rounded-xl border border-nova-violet/30 bg-gradient-to-r from-nova-violet/20 to-nova-blue/10" />}
              <Icon className="relative h-4 w-4" /><span className="relative">{label}</span>
              {href === '/mining' && mining?.running && <span className="relative ml-auto h-2 w-2 animate-pulse rounded-full bg-amber-400" />}
            </Link>
          ))}
        </nav>
        <div className="card space-y-2 p-3 text-xs">
          <div className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-400' : 'bg-rose-500'}`} />{connected ? 'Nœud connecté' : 'Nœud hors ligne'}</div>
          {address && <div className="flex items-center gap-2 text-slate-400"><span className={`h-2 w-2 rounded-full ${unlocked ? 'bg-violet-400' : 'bg-slate-600'}`} /><span className="font-mono">{short(address, 6)}</span></div>}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-white/5 bg-ink-950/70 px-4 py-3 backdrop-blur-xl lg:hidden">
          <Logo />
          <span className={`h-2.5 w-2.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-rose-500'}`} aria-label={connected ? 'connecté' : 'hors ligne'} />
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-28 sm:px-6 lg:py-10 lg:pb-10">
          {!connected && (
            <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200">
              Connexion au nœud NovaCoin impossible. Lancez le backend (<code className="font-mono">npm run dev</code>) ou vérifiez l’URL dans Paramètres.
            </div>
          )}
          {children}
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-9 border-t border-white/5 bg-ink-950/90 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
        {NAV.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className={`flex min-w-0 flex-col items-center gap-1 py-2.5 text-[10px] ${active(href) ? 'text-violet-300' : 'text-slate-500'}`}>
            <Icon className="h-5 w-5" /><span className="w-full truncate text-center">{label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
