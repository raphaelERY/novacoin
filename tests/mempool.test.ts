import { describe, expect, it } from 'vitest';
import { signTransaction, verifyTxSignature } from '@nova/shared';
import { newNode, mineOn, tx, wallet } from './helpers';

const UNIT = 100_000_000n;

describe('mempool', () => {
  it('nonces séquentiels et protection double dépense avant confirmation', () => {
    const n = newNode(), alice = wallet(), bob = wallet();
    mineOn(n.chain, alice.address); // 50 NVC
    n.submitTx(tx(alice, bob.address, 20n * UNIT, 0));
    expect(n.mempool.nextNonce(alice.address, n.chain.state)).toBe(1);
    expect(() => n.submitTx(tx(alice, bob.address, 1n, 0))).toThrow(/Nonce/); // même nonce
    expect(() => n.submitTx(tx(alice, bob.address, 1n, 5))).toThrow(/Nonce/); // trou de nonce
    expect(() => n.submitTx(tx(alice, bob.address, 30n * UNIT, 1))).toThrow(/Solde/); // 20+30+frais > 50
    n.submitTx(tx(alice, bob.address, 29n * UNIT, 1));
    expect(n.mempool.txs.size).toBe(2);
    n.close();
  });

  it('rejette les entrées malformées', () => {
    const n = newNode();
    for (const bad of [null, 'x', [], {}, { hash: 1 }]) expect(() => n.submitTx(bad)).toThrow();
    n.close();
  });

  it('sélection par frais en respectant les nonces, puis nettoyage après bloc', () => {
    const n = newNode(), alice = wallet(), bob = wallet(), miner = wallet();
    mineOn(n.chain, alice.address);
    mineOn(n.chain, bob.address);
    n.submitTx(tx(alice, miner.address, UNIT, 0, 1000n));
    n.submitTx(tx(alice, miner.address, UNIT, 1, 90000n));
    n.submitTx(tx(bob, miner.address, UNIT, 0, 5000n));
    const sel = n.mempool.select(n.chain.state);
    expect(sel).toHaveLength(3);
    // alice#0 doit précéder alice#1 malgré des frais plus faibles
    expect(sel.findIndex((t) => t.nonce === 0 && t.from === alice.address)).toBeLessThan(sel.findIndex((t) => t.nonce === 1));
    const b = mineOn(n.chain, miner.address, sel);
    n.mempool.revalidate(n.chain.state);
    expect(n.mempool.txs.size).toBe(0);
    expect(b.transactions[0].amount).toBe((50n * UNIT + 96000n).toString());
    n.close();
  });

  it('libellé de virement : signé, inaltérable, borné', () => {
    const n = newNode(), alice = wallet(), bob = wallet();
    mineOn(n.chain, alice.address);
    const base = { from: alice.address, to: bob.address, amount: '100', fee: '1000', timestamp: Date.now() };
    const t = signTransaction({ ...base, nonce: 0, memo: 'Loyer mars | appart' }, alice.privateKey);
    expect(verifyTxSignature(t)).toBe(true);
    expect(verifyTxSignature({ ...t, memo: 'Loyer avril | appart' })).toBe(false); // libellé modifié => signature invalide
    expect(() => n.submitTx({ ...t, memo: 'autre' })).toThrow(/Hash/);
    n.submitTx(t);
    const b = mineOn(n.chain, alice.address, n.mempool.select(n.chain.state));
    expect(b.transactions[1].memo).toBe('Loyer mars | appart');
    // memo vide retiré à la signature ; trop long ou caractère de contrôle refusé
    expect('memo' in signTransaction({ ...base, nonce: 1, memo: '' }, alice.privateKey)).toBe(false);
    expect(() => n.submitTx(signTransaction({ ...base, nonce: 1, memo: 'x'.repeat(141) }, alice.privateKey))).toThrow(/Libellé/);
    expect(() => n.submitTx(signTransaction({ ...base, nonce: 1, memo: 'a\nb' }, alice.privateKey))).toThrow(/Libellé/);
    n.close();
  });
});
