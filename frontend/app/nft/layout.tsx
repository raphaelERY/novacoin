import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { NftShell } from '@/components/NftShell';

export const metadata: Metadata = { title: 'Nova NFT — boutique', description: 'NFT de la blockchain NovaCoin, payables en NVC ou par PayPal' };
export default function NftLayout({ children }: { children: ReactNode }) {
  return <NftShell>{children}</NftShell>;
}
