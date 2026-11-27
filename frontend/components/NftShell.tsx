'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Gem, Images, Landmark, Shield } from 'lucide-react';
import { useLive } from '@/lib/live';

const NAV = [
  { href: '/nft', label: 'Galerie', icon: Images },
  { href: '/nft/mes-nft', label: 'Mes NFT', icon: Gem },
  { href: '/banque', label: 'Ma banque', icon: Landmark },
];

export function NftShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { connected } = useLive();
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-white/5 bg-ink-950/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <Link href="/nft" className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-fuchsia-500 via-nova-violet to-nova-blue shadow-lg shadow-fuchsia-500/20"><Gem className="h-5 w-5" /></div>
            <div className="leading-tight"><div className="font-bold">Nova <span className="gradient-text">NFT</span></div><div className="text-[10px] uppercase tracking-widest text-slate-400">sur la blockchain NovaCoin</div></div>
          </Link>
          <nav className="flex items-center gap-1 text-sm" aria-label="Boutique">
            {NAV.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} className={`flex items-center gap-1.5 rounded-lg px-3 py-2 font-medium transition ${path === href ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white'}`}>
                <Icon className="h-4 w-4" /><span className="hidden sm:inline">{label}</span>
              </Link>
            ))}
            <Link href="/nft/admin" aria-label="Administration" className="rounded-lg p-2 text-slate-500 hover:text-white"><Shield className="h-4 w-4" /></Link>
            <span className={`ml-1 h-2 w-2 rounded-full ${connected ? 'bg-emerald-400' : 'bg-rose-500'}`} aria-label={connected ? 'connecté' : 'hors ligne'} />
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
      <footer className="mx-auto max-w-6xl px-4 pb-10 text-xs text-slate-500">
        Chaque NFT est un jeton unique et numéroté de la blockchain NovaCoin (expérimentale, non auditée). Un NFT n’est pas un placement : sa valeur de revente n’est pas garantie. <Link href="/livre-blanc" className="underline">Livre blanc</Link>
      </footer>
    </div>
  );
}
