'use client';
import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Check, Copy, Loader2, AlertTriangle } from 'lucide-react';
import { formatAmount } from '@nova/shared';

export function Card({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay }} className={`card p-5 ${className}`}>
      {children}
    </motion.div>
  );
}

type Variant = 'primary' | 'ghost' | 'danger';
export function Button({ variant = 'primary', loading, children, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-gradient-to-r from-nova-violet to-nova-blue text-white shadow-lg shadow-nova-violet/25 hover:brightness-110',
    ghost: 'border border-white/10 bg-white/[0.03] text-slate-200 hover:bg-white/[0.07]',
    danger: 'border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20',
  };
  return (
    <button {...p} disabled={p.disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${styles[variant]} ${className}`}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-400">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Stat({ label, value, icon, hint }: { label: string; value: ReactNode; icon?: ReactNode; hint?: string }) {
  return (
    <div className="card p-4">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-slate-400">{icon}{label}</div>
      <div className="mt-2 truncate text-xl font-semibold">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export const Amount = ({ units, className = '' }: { units: string | bigint; className?: string }) => (
  <span className={className}>{formatAmount(units)} <span className="text-slate-400">NVC</span></span>
);

export function CopyButton({ text, label, className = 'text-slate-400 hover:bg-white/10 hover:text-white' }: { text: string; label?: string; className?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" aria-label="Copier"
      onClick={async () => { await navigator.clipboard?.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500); }}
      className={`inline-flex items-center gap-1.5 rounded-lg p-1.5 transition ${className}`}>
      {ok ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
      {label && <span className="text-xs">{ok ? 'Copié' : label}</span>}
    </button>
  );
}

export const short = (h: string, n = 8) => (h.length > n * 2 + 1 ? `${h.slice(0, n)}…${h.slice(-n)}` : h);

export function HashLink({ href, hash, n = 8 }: { href: string; hash: string; n?: number }) {
  return <Link href={href} className="font-mono text-nova-cyan/90 hover:text-nova-cyan hover:underline">{short(hash, n)}</Link>;
}

export const AddressLink = ({ address, n = 8 }: { address: string; n?: number }) =>
  address === 'COINBASE' ? <span className="font-mono text-amber-300">COINBASE</span> : <HashLink href={`/explorer/address/${address}`} hash={address} n={n} />;

export function timeAgo(ts: number) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return `il y a ${s}s`;
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  return new Date(ts).toLocaleDateString('fr-FR');
}

export function formatHashrate(h: number) {
  const u = ['H/s', 'kH/s', 'MH/s', 'GH/s', 'TH/s'];
  let i = 0;
  while (h >= 1000 && i < u.length - 1) { h /= 1000; i++; }
  return `${h.toFixed(i ? 2 : 0)} ${u[i]}`;
}
export const formatNumber = (n: number) => n.toLocaleString('fr-FR');

export const ErrorBox = ({ children }: { children: ReactNode }) => (
  <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><div className="break-words">{children}</div>
  </div>
);

export const Empty = ({ children }: { children: ReactNode }) => <div className="py-10 text-center text-sm text-slate-500">{children}</div>;

export const Spinner = () => <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-nova-violet" /></div>;

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: 'green' | 'amber' | 'violet' | 'slate' }) {
  const t = { green: 'bg-emerald-500/15 text-emerald-300', amber: 'bg-amber-500/15 text-amber-300', violet: 'bg-nova-violet/15 text-violet-300', slate: 'bg-white/5 text-slate-300' }[tone];
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${t}`}>{children}</span>;
}
