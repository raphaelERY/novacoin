import { CONFIG } from './config';

const D = CONFIG.decimals;

/** "1.5" -> 150000000n. Refuse les formats ambigus ou trop de décimales. */
export function parseAmount(input: string): bigint {
  const s = input.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error('Montant invalide');
  const [int, frac = ''] = s.split('.');
  if (frac.length > D) throw new Error(`Maximum ${D} décimales`);
  return BigInt(int) * 10n ** BigInt(D) + BigInt(frac.padEnd(D, '0'));
}

/** 150000000n -> "1.5" */
export function formatAmount(units: bigint | string, maxFrac = D): string {
  const v = BigInt(units);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const base = 10n ** BigInt(D);
  const frac = (abs % base).toString().padStart(D, '0').slice(0, maxFrac).replace(/0+$/, '');
  const int = (abs / base).toLocaleString('en-US');
  return (neg ? '-' : '') + int + (frac ? '.' + frac : '');
}
