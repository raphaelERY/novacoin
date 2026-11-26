'use client';
import { apiBase } from './api';

export interface ShopItem {
  id: string; collection: string; name: string; description: string; image: string;
  priceEurCents: number; priceNvc: string; supply: number; remaining: number; active: boolean; createdAt: number;
}
export interface ShopInfo { enabled: boolean; shopAddress: string | null; payTo: string | null; shopBalance: string; paypal: { clientId: string; live: boolean } | null; items: ShopItem[] }
export interface Order { id: string; itemId: string; buyer: string; method: 'nvc' | 'paypal'; status: 'pending' | 'paid' | 'sent' | 'delivered' | 'refund'; priceNvc: string; priceEurCents: number; createdAt: number; edition?: number; nftId?: string; error?: string }
export interface Nft { id: string; owner: string; creator: string; collection: string; name: string; image: string; edition: number; supply: number }

export const imageUrl = (hash: string) => `${apiBase()}/api/shop/images/${hash}`;
export const eur = (cents: number) => (cents / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

/**
 * Pouvoir d'achat du NVC dans la boutique (prix en € ÷ prix en NVC de chaque article).
 * Ce n'est PAS un cours de marché : c'est ce que 1 NVC permet d'acheter ici.
 */
export function shopRate(items: ShopItem[]): { min: number; max: number } | null {
  const r = items.filter((i) => i.priceEurCents > 0).map((i) => i.priceEurCents / 100 / (Number(i.priceNvc) / 1e8));
  return r.length ? { min: Math.min(...r), max: Math.max(...r) } : null;
}
