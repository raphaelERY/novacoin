import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { BankShell } from '@/components/bank';

export const metadata: Metadata = { title: 'NovaCoin Banque' };
export default function BankLayout({ children }: { children: ReactNode }) {
  return <BankShell>{children}</BankShell>;
}
