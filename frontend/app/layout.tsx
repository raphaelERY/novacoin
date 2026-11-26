import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { connection } from 'next/server';
import './globals.css';
import { LiveProvider } from '@/lib/live';
import { WalletProvider } from '@/lib/wallet';
import { Shell } from '@/components/Shell';

export const metadata: Metadata = {
  title: 'NovaCoin Wallet',
  description: 'Wallet, mineur et explorateur de la blockchain expérimentale NovaCoin (NVC)',
  appleWebApp: { capable: true, title: 'NovaCoin', statusBarStyle: 'black-translucent' },
};
export const viewport: Viewport = { themeColor: '#05070f', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  await connection(); // rendu à la requête : nécessaire pour appliquer le nonce CSP
  return (
    <html lang="fr">
      <body className="antialiased">
        <LiveProvider><WalletProvider><Shell>{children}</Shell></WalletProvider></LiveProvider>
      </body>
    </html>
  );
}
