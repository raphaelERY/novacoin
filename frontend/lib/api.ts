'use client';
import { useCallback, useEffect, useState } from 'react';
import type { Transaction } from '@nova/shared';
import { useLive } from './live';

const KEY = 'nova.apiUrl';

export function apiBase(): string {
  if (typeof window === 'undefined') return process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
  try { const v = localStorage.getItem(KEY); if (v) return v; } catch { /* stockage indisponible */ }
  if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;
  // site ouvert sur :3000 (développement) → nœud sur :4000 ; sinon tout passe par la même adresse (Caddy, tunnel)
  return location.port === '3000' ? `${location.protocol}//${location.hostname}:4000` : location.origin;
}
export function setApiBase(url: string | null) {
  try { if (url) localStorage.setItem(KEY, url.replace(/\/+$/, '')); else localStorage.removeItem(KEY); } catch { /* ignore */ }
}

let noCookies = false;

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  // la session admin est un cookie HttpOnly : jamais lisible par le JavaScript de la page
  const go = (credentials: RequestCredentials) => fetch(apiBase() + '/api' + path, {
    ...init, credentials, headers: { 'content-type': 'application/json', ...init?.headers },
  });
  // Nœud sur une autre origine configuré avec CORS '*' : le navigateur refuse toute requête avec cookies → on réessaie sans, et on s'en souvient
  const res = noCookies ? await go('omit') : await go('include').catch(() => { noCookies = true; return go('omit'); });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Erreur ${res.status}`);
  return body as T;
}
export const post = <T,>(path: string, data: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(data) });

/** Charge une ressource et la recharge automatiquement à chaque nouveau bloc / tx reçu par WebSocket. */
export function useApi<T>(path: string | null) {
  const { version } = useLive();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    if (!path) return;
    try { setData(await api<T>(path)); setError(null); }
    catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [path]);
  useEffect(() => { void reload(); }, [reload, version]);
  return { data, error, loading, reload };
}

// ---- Types des réponses ----
export interface Info {
  name: string; symbol: string; decimals: number; height: number; tipHash: string; genesisHash: string;
  difficulty: number; nextDifficulty: number; totalWork: string; reward: string; nextHalving: number; supply: string;
  mempool: number; peers: number; mining: boolean; maxSupply: string; adminRequired: boolean;
  config: { minFee: number; targetBlockTime: number; halvingInterval: number; initialReward: number; maxTxPerBlock: number; [k: string]: unknown };
}
export interface Stats {
  height: number; difficulty: number; avgBlockTime: number | null; networkHashrate: number; supply: string;
  accounts: number; mempool: number; peers: number;
  series: { height: number; difficulty: number; txCount: number; blockTime: number | null }[];
}
export interface BlockSummary { height: number; hash: string; previousHash: string; timestamp: number; difficulty: number; nonce: number; miner: string; txCount: number; reward: string }
export interface BlockDetail extends BlockSummary { merkleRoot: string; transactions: Transaction[]; confirmations: number; size: number }
export interface TxView extends Transaction { status: 'pending' | 'confirmed'; blockHeight?: number; blockHash?: string; confirmations?: number }
export interface AddressInfo {
  address: string; name: string | null; balance: string; spendable: string; locked: string; pendingIn: string; pendingOut: string; nonce: number; nextNonce: number;
  txCount: number; minedBlocks: number; pending: TxView[]; transactions: TxView[];
}
export interface MinedRecord { height: number; hash: string; reward: string; timestamp: number; durationMs: number; txCount: number }
export interface MiningStatus {
  running: boolean; address: string; threads: number; maxThreads: number; hashrate: number; totalHashes: number;
  startedAt: number | null; currentJob: { height: number; difficulty: number; txCount: number; startedAt: number } | null;
  mined: MinedRecord[]; difficulty?: number; reward?: string; targetBlockTime?: number;
}
export interface Peer { url: string | null; remote: string; inbound: boolean; height: number; connected: boolean }
