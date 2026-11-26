'use client';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  keyPairFromMnemonic, keyPairFromPrivateKey, openVault, passwordProblems, pwnedCount, sealVault,
  type KeyPair, type Vault, type VaultSecret,
} from '@nova/shared';

/**
 * Wallet local : la clé privée est chiffrée (Argon2id + AES-256-GCM, voir shared/src/vault.ts) dans le navigateur
 * et n'est jamais envoyée au nœud. Le mot de passe n'est stocké nulle part ; déverrouillée, la clé ne vit qu'en mémoire.
 */
interface WalletCtx {
  ready: boolean; address: string | null; unlocked: KeyPair | null;
  create(mnemonic: string, password: string): Promise<void>;
  importPrivateKey(pk: string, password: string): Promise<void>;
  unlock(password: string): Promise<void>;
  reveal(password: string): Promise<VaultSecret>;
  lock(): void; remove(): void;
}

const KEY = 'nova.wallet';
const IDLE_LOCK_MS = 15 * 60_000;
const Ctx = createContext<WalletCtx | null>(null);
export const useWallet = () => useContext(Ctx)!;

const load = (): Vault | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } };
const persist = (v: Vault) => localStorage.setItem(KEY, JSON.stringify(v));

/** Refuse les mots de passe faibles ou présents dans des fuites connues (nouveaux mots de passe uniquement). */
async function assertStrong(password: string, address: string) {
  const problems = passwordProblems(password, [address]);
  if (problems.length) throw new Error('Mot de passe refusé : ' + problems.join(' ; '));
  const leaks = await pwnedCount(password);
  if (leaks) throw new Error(`Mot de passe refusé : il apparaît ${leaks.toLocaleString('fr-FR')} fois dans des fuites de données connues`);
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [stored, setStored] = useState<Vault | null>(null);
  const [unlocked, setUnlocked] = useState<KeyPair | null>(null);
  useEffect(() => { setStored(load()); setReady(true); }, []);

  // verrouillage automatique après 15 min sans activité
  useEffect(() => {
    if (!unlocked) return;
    let timer = setTimeout(() => setUnlocked(null), IDLE_LOCK_MS);
    const reset = () => { clearTimeout(timer); timer = setTimeout(() => setUnlocked(null), IDLE_LOCK_MS); };
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => { clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, reset)); };
  }, [unlocked]);

  const save = useCallback(async (kp: KeyPair, secret: VaultSecret, password: string) => {
    await assertStrong(password, kp.address);
    const v = await sealVault(secret, kp.address, password);
    persist(v);
    setStored(v);
    setUnlocked(kp);
  }, []);

  const value: WalletCtx = {
    ready, address: stored?.address ?? null, unlocked,
    create: async (mnemonic, password) => { const kp = keyPairFromMnemonic(mnemonic); await save(kp, { privateKey: kp.privateKey, mnemonic: mnemonic.trim().toLowerCase().split(/\s+/).join(' ') }, password); },
    importPrivateKey: async (pk, password) => { const kp = keyPairFromPrivateKey(pk); await save(kp, { privateKey: kp.privateKey }, password); },
    unlock: async (password) => {
      if (!stored) throw new Error('Aucun wallet');
      const secret = await openVault(stored, password);
      const kp = keyPairFromPrivateKey(secret.privateKey);
      if (kp.address !== stored.address) throw new Error('Coffre corrompu');
      if (stored.v === 1) { const v = await sealVault(secret, kp.address, password); persist(v); setStored(v); } // migration PBKDF2 → Argon2id
      setUnlocked(kp);
    },
    reveal: async (password) => { if (!stored) throw new Error('Aucun wallet'); return openVault(stored, password); },
    lock: () => setUnlocked(null),
    remove: () => { localStorage.removeItem(KEY); setStored(null); setUnlocked(null); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
