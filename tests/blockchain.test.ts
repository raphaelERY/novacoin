import { describe, expect, it } from 'vitest';
import { CONFIG, blockHash, meetsTarget } from '@nova/shared';
import { Blockchain } from '../backend/src/core/blockchain';
import { Store } from '../backend/src/db/store';
import { TEST_CONFIG, mine, mineOn, tx, wallet } from './helpers';

const cfg = { ...CONFIG, ...TEST_CONFIG };
const UNIT = 100_000_000n;

describe('blockchain', () => {
  it('genesis déterministe et chaîne valide', () => {
    const a = new Blockchain(cfg), b = new Blockchain(cfg);
    expect(a.chain[0].hash).toBe(b.chain[0].hash);
    expect(a.height).toBe(0);
  });

  it('mine, récompense le mineur et applique le halving', () => {
    const c = new Blockchain(cfg), m = wallet();
    for (let i = 0; i < 6; i++) mineOn(c, m.address);
    // blocs 1-4 : 50 NVC, bloc 5+ : 25 NVC (halvingInterval = 5 en test)
    expect(c.reward(4)).toBe(50n * UNIT);
    expect(c.reward(5)).toBe(25n * UNIT);
    expect(c.reward(10)).toBe(12n * UNIT + 50_000_000n);
    expect(c.state.balance(m.address)).toBe(4n * 50n * UNIT + 2n * 25n * UNIT);
    expect(c.supply()).toBe(c.state.balance(m.address));
    expect(() => c.validateChain(c.chain)).not.toThrow();
  });

  it('rejette les blocs invalides', () => {
    const c = new Blockchain(cfg), m = wallet();
    mineOn(c, m.address);
    const good = mine(c.template(m.address, []));
    const bad = [
      { ...good, hash: 'f'.repeat(64) },
      { ...good, previousHash: '0'.repeat(64) },
      { ...good, height: 5 },
      { ...good, difficulty: good.difficulty + 1 },
      { ...good, timestamp: Date.now() + 3_600_000 },
      { ...good, transactions: [{ ...good.transactions[0], amount: (51n * UNIT).toString() }] },
      { ...good, nonce: good.nonce + 1 },
      { ...good, transactions: 'x' },
      null,
    ];
    for (const b of bad) expect(() => c.addBlock(b as never)).toThrow();
    // hash recalculé correctement mais ne satisfaisant pas la cible
    let n = 0;
    while (meetsTarget(blockHash({ ...good, nonce: n }), good.difficulty)) n++;
    expect(() => c.addBlock({ ...good, nonce: n, hash: blockHash({ ...good, nonce: n }) })).toThrow(/preuve de travail/);
    c.addBlock(good);
    expect(c.height).toBe(2);
    expect(() => c.addBlock(good)).toThrow(/déjà connu/);
  });

  it('transactions : frais au mineur, nonce, double dépense dans un bloc', () => {
    const c = new Blockchain(cfg), alice = wallet(), bob = wallet(), miner = wallet();
    mineOn(c, alice.address);
    const t1 = tx(alice, bob.address, 10n * UNIT, 0, 5000n);
    mineOn(c, miner.address, [t1]);
    expect(c.state.balance(bob.address)).toBe(10n * UNIT);
    expect(c.state.balance(alice.address)).toBe(40n * UNIT - 5000n);
    expect(c.state.balance(miner.address)).toBe(50n * UNIT + 5000n);
    // rejouer t1 : nonce déjà utilisé
    expect(() => mineOn(c, miner.address, [t1])).toThrow(/Nonce/);
    // double dépense : deux tx dont la somme dépasse le solde
    const a = tx(alice, bob.address, 30n * UNIT, 1), b = tx(alice, bob.address, 30n * UNIT, 2);
    expect(() => mineOn(c, miner.address, [a, b])).toThrow(/Solde insuffisant/);
    // frais trop bas
    expect(() => mineOn(c, miner.address, [tx(alice, bob.address, 1n, 1, 1n)])).toThrow(/Frais/);
  });

  it('ajuste la difficulté selon le temps des blocs', () => {
    const c = new Blockchain({ ...cfg, targetBlockTime: 3600 }), m = wallet();
    for (let i = 0; i < 4; i++) mineOn(c, m.address);
    // blocs minés bien plus vite que 1h : la difficulté monte (bornée à x4 par bloc)
    expect(c.nextDifficulty()).toBeGreaterThan(c.tip.difficulty);
    expect(c.nextDifficulty()).toBeLessThanOrEqual(c.tip.difficulty * cfg.maxAdjustFactor);
  });

  it('persiste dans SQLite et revalide au redémarrage', () => {
    const path = `/tmp/nova-test-${process.pid}-${Date.now()}.db`;
    const s1 = new Store(path), c1 = new Blockchain(cfg, s1), m = wallet();
    for (let i = 0; i < 3; i++) mineOn(c1, m.address);
    s1.close();
    const s2 = new Store(path), c2 = new Blockchain(cfg, s2);
    expect(c2.height).toBe(3);
    expect(c2.state.balance(m.address)).toBe(c1.state.balance(m.address));
    expect(s2.txsByAddress(m.address, 10, 0)).toHaveLength(3);
    s2.close();
  });

  it('réorganisation vers la chaîne la plus travaillée', () => {
    const a = new Blockchain(cfg), b = new Blockchain(cfg), m = wallet();
    mineOn(a, m.address);
    for (let i = 0; i < 3; i++) mineOn(b, m.address);
    a.replaceChain(b.chain);
    expect(a.tip.hash).toBe(b.tip.hash);
    expect(() => a.replaceChain(a.chain.slice(0, 2))).toThrow(/moins de travail/);
  });
});
