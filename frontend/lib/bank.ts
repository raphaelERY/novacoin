'use client';
import { useEffect, useState } from 'react';
import { NAME_RE, formatAmount, normName } from '@nova/shared';
import { api, useApi, type AddressInfo, type TxView } from './api';

// --- Bénéficiaires & titulaire : stockés sur l'appareil (aucune donnée perso envoyée au nœud) ---
export interface Beneficiary { name: string; address: string }
const BEN = 'nova.bank.beneficiaries';
const HOLDER = 'nova.bank.holder';

const read = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? '') as T; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage indisponible */ } };

/** État partagé entre composants de la page, persistant dans localStorage. */
function useStored<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(initial);
  useEffect(() => {
    const sync = () => setV(read(key, initial));
    sync();
    window.addEventListener(`store:${key}`, sync); // garde l'en-tête et les pages ouvertes à jour
    return () => window.removeEventListener(`store:${key}`, sync);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return [v, (n: T) => { write(key, n); window.dispatchEvent(new Event(`store:${key}`)); }] as const;
}
export const useBeneficiaries = () => useStored<Beneficiary[]>(BEN, []);
export const useHolder = () => useStored<string>(HOLDER, '');

/** Numéro de compte = adresse, présentée par blocs de 4 comme un IBAN. */
export const accountNumber = (a: string) => a.toUpperCase().replace(/(.{4})/g, '$1 ').trim();

// --- Opérations ---
export interface Operation extends TxView { delta: bigint; balanceAfter: bigint | null; label: string; counterparty: string }

/** Variation du solde de `me` pour une tx (crédit positif, débit négatif frais compris). */
export function delta(t: TxView, me: string): bigint {
  let d = 0n;
  if (t.to === me) d += BigInt(t.amount);
  if (t.from === me) d -= BigInt(t.amount) + BigInt(t.fee);
  return d;
}

export function describe(t: TxView, me: string, names: Map<string, string>): { label: string; counterparty: string } {
  if (t.from === 'COINBASE') return { label: t.blockHeight === 0 ? 'Dotation initiale (bloc genesis)' : 'Récompense de minage', counterparty: 'Réseau NovaCoin' };
  const other = t.from === me ? t.to : t.from;
  const who = names.get(other) ?? `${other.slice(0, 10)}…${other.slice(-4)}`;
  const kind = t.from === me ? `Virement émis vers ${who}` : `Virement reçu de ${who}`;
  return { label: t.memo ? `${kind} — ${t.memo}` : kind, counterparty: other };
}

/**
 * Toutes les opérations confirmées, de la plus récente à la plus ancienne, avec le solde après chacune
 * (reconstruit depuis le solde actuel). shortcut: charge tout l'historique, paginer côté serveur au-delà de quelques milliers d'opérations.
 */
export async function loadStatement(me: string, names: Map<string, string>): Promise<{ info: AddressInfo; ops: Operation[] }> {
  const first = await api<AddressInfo>(`/address/${me}?limit=200`);
  const txs = [...first.transactions];
  while (txs.length < first.txCount) {
    const page = await api<AddressInfo>(`/address/${me}?limit=200&offset=${txs.length}`);
    if (!page.transactions.length) break;
    txs.push(...page.transactions);
  }
  let running = BigInt(first.balance);
  const ops = txs.map((t) => {
    const d = delta(t, me);
    const op = { ...t, ...describe(t, me, names), delta: d, balanceAfter: running };
    running -= d;
    return op;
  });
  return { info: first, ops };
}

/** Montant au format bancaire français : 1 234,5 */
export const fr = (units: bigint | string, frac = 8) => formatAmount(units, frac).replace(/,/g, ' ').replace('.', ',');

export function toCsv(ops: Operation[]): string {
  const num = (v: bigint) => formatAmount(v < 0n ? -v : v).replace(/,/g, '').replace('.', ',');
  // anti-injection de formules (CSV injection) : une cellule commençant par = + - @ serait exécutée par Excel
  const esc = (s: string) => `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;
  const rows = ops.map((o) => [
    new Date(o.timestamp).toLocaleString('fr-FR'), esc(o.label), esc(o.counterparty),
    o.delta < 0n ? num(o.delta) : '', o.delta > 0n ? num(o.delta) : '', o.balanceAfter === null ? '' : num(o.balanceAfter), o.hash,
  ].join(';'));
  return '﻿' + ['Date;Libellé;Contrepartie;Débit (NVC);Crédit (NVC);Solde (NVC);Référence', ...rows].join('\r\n');
}

export function download(name: string, content: string, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Résout « @pseudo » en adresse via l'annuaire de la blockchain ; une adresse nvc… est rendue telle quelle. */
export function useResolved(input: string) {
  const v = input.trim(), isName = v.startsWith('@'), n = normName(v), ok = NAME_RE.test(n);
  const { data, error } = useApi<{ name: string; address: string }>(isName && ok ? `/names/${n}` : null);
  if (!isName) return { address: v, name: null as string | null, error: '' };
  if (!ok) return { address: '', name: n, error: 'Pseudo invalide (3 à 20 caractères : a-z, 0-9, _)' };
  const hit = data?.name === n; // ignore la réponse d'un pseudo tapé juste avant
  return { address: hit ? data!.address : '', name: n, error: hit ? '' : (error ?? '') };
}
