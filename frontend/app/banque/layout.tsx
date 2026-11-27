import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { BankShell } from '@/components/bank';

export const metadata: Metadata = {
  title: 'NOVA Banque',
  icons: { apple: '/app/apple-180.png' },
  appleWebApp: { capable: true, title: 'NOVA', statusBarStyle: 'black-translucent' },
};
export const viewport: Viewport = { themeColor: '#0a0a0a', viewportFit: 'cover' };
export default function BankLayout({ children }: { children: ReactNode }) {
  return <BankShell>{children}</BankShell>;
}
