import { describe, expect, it } from 'vitest';
import {
  addressFromPublicKey, formatAmount, isValidAddress, keyPairFromMnemonic, keyPairFromPrivateKey,
  merkleRoot, newMnemonic, parseAmount, verifyTxSignature,
} from '@nova/shared';
import { tx, wallet } from './helpers';

describe('wallet & crypto', () => {
  it('dérive des clés déterministes depuis la phrase de récupération', () => {
    const m = newMnemonic();
    expect(m.split(' ')).toHaveLength(12);
    const a = keyPairFromMnemonic(m), b = keyPairFromMnemonic(`  ${m.toUpperCase()} `);
    expect(a).toEqual(b);
    expect(keyPairFromPrivateKey(a.privateKey)).toEqual(a);
    expect(a.address).toBe(addressFromPublicKey(a.publicKey));
  });

  it('refuse phrase et clé invalides', () => {
    expect(() => keyPairFromMnemonic('abandon abandon abandon')).toThrow();
    expect(() => keyPairFromPrivateKey('zz')).toThrow();
  });

  it('valide le checksum des adresses', () => {
    const { address } = wallet();
    expect(isValidAddress(address)).toBe(true);
    const tampered = address.slice(0, 10) + (address[10] === 'a' ? 'b' : 'a') + address.slice(11);
    expect(isValidAddress(tampered)).toBe(false);
    expect(isValidAddress('COINBASE')).toBe(false);
    expect(isValidAddress(42)).toBe(false);
  });

  it('signe et vérifie ; toute altération invalide la signature', () => {
    const w = wallet(), to = wallet().address;
    const t = tx(w, to, 5n, 0);
    expect(verifyTxSignature(t)).toBe(true);
    expect(verifyTxSignature({ ...t, signature: t.signature.replace(/^./, (c) => (c === '0' ? '1' : '0')) })).toBe(false);
    // clé d'un autre wallet : l'adresse ne correspond plus
    expect(verifyTxSignature({ ...t, publicKey: wallet().publicKey })).toBe(false);
    expect(() => tx(w, to, 1n, 0) && tx({ ...w, address: to }, w.address, 1n, 0)).toThrow();
  });

  it('montants en entiers exacts', () => {
    expect(parseAmount('1.5')).toBe(150_000_000n);
    expect(parseAmount('0,00000001')).toBe(1n);
    expect(() => parseAmount('0.000000001')).toThrow();
    expect(() => parseAmount('-1')).toThrow();
    expect(() => parseAmount('1e5')).toThrow();
    expect(formatAmount(150_000_000n)).toBe('1.5');
    expect(formatAmount('5000000000')).toBe('50');
  });

  it('racine de Merkle', () => {
    expect(merkleRoot(['a'])).toBe('a');
    expect(merkleRoot(['a', 'b'])).not.toBe(merkleRoot(['b', 'a']));
  });
});
