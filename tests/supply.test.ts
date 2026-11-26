import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { CONFIG, lockedPremine } from '@nova/shared';
import { Blockchain } from '../backend/src/core/blockchain';
import { createApp } from '../backend/src/api/server';
import { NovaNode } from '../backend/src/node';
import { mineOn, tx, wallet } from './helpers';

const UNIT = 100_000_000n;
const owner = wallet();
// config de production (récompense 20, halving 210 000, 21 M max) avec difficulté basse pour miner vite
const prod = { ...CONFIG, premineAddress: owner.address, initialDifficulty: 50, minDifficulty: 10 };
const DAY = 86_400_000;

describe('premine et offre maximale', () => {
  it('le genesis crédite 60 % de l’offre au propriétaire, dépensables', () => {
    // vesting terminé pour ce test : tout le premine est dépensable
    const c = new Blockchain({ ...prod, vestingStart: Date.now() - 1000 * DAY }), bob = wallet();
    expect(c.state.balance(owner.address)).toBe(12_600_000n * UNIT);
    expect(c.supply(0) * 100n / (21_000_000n * UNIT)).toBe(60n);
    mineOn(c, bob.address, [tx(owner, bob.address, 5n * UNIT, 0)]);
    expect(c.state.balance(bob.address)).toBe(5n * UNIT + 20n * UNIT + 1000n);
    expect(() => c.validateChain(c.chain)).not.toThrow();
  });

  it('jamais plus de 21 M NVC : toutes les récompenses futures + premine ≤ maxSupply', () => {
    const c = new Blockchain(prod);
    const total = c.supply(64 * prod.halvingInterval);
    expect(total).toBeLessThanOrEqual(21_000_000n * UNIT);
    expect(total).toBeGreaterThan(20_999_000n * UNIT); // l'émission tend bien vers 21 M
    expect(c.reward(64 * prod.halvingInterval)).toBe(0n);
  });

  it('refuse une config qui pourrait dépasser le plafond ou sans adresse de premine', () => {
    expect(() => new Blockchain({ ...prod, initialReward: 50 })).toThrow(/maxSupply/);
    expect(() => new Blockchain({ ...prod, premineAddress: '' })).toThrow(/premineAddress/);
  });

  it('un pair ne peut pas imposer un genesis avec un autre premine', () => {
    const mine = new Blockchain(prod), other = new Blockchain({ ...prod, premineAddress: wallet().address });
    mineOn(other, owner.address);
    expect(() => mine.replaceChain(other.chain)).toThrow(/Genesis/);
  });

  it('l’API expose le premine dans la masse émise (accès admin : voir security.test.ts)', async () => {
    const node = new NovaNode({ config: prod });
    const { app } = createApp(node);
    expect((await request(app).get('/api/info')).body).toMatchObject({ adminRequired: false, supply: (12_600_000n * UNIT).toString() });
    node.close();
  });

  it('vesting : premine bloqué puis libéré par 24 tranches de 525 000 NVC, vérifié dans les blocs', () => {
    const start = Date.now() - 45 * DAY; // 2 tranches libérées (jour 0 et jour 30)
    const cfg = { ...prod, vestingStart: start, vestingPeriods: 24 };
    expect(lockedPremine(cfg, start - 1)).toBe(12_600_000n * UNIT);
    expect(lockedPremine(cfg, start)).toBe(12_075_000n * UNIT);
    expect(lockedPremine(cfg, start + 690 * DAY)).toBe(0n);
    const c = new Blockchain(cfg), bob = wallet();
    // 1 050 000 NVC libérés : dépenser plus est refusé par le consensus
    expect(() => mineOn(c, bob.address, [tx(owner, bob.address, 1_050_000n * UNIT, 0)])).toThrow(/bloqué/);
    mineOn(c, bob.address, [tx(owner, bob.address, 1_000_000n * UNIT, 0)]);
    expect(c.state.balance(bob.address)).toBe(1_000_000n * UNIT + 20n * UNIT + 1000n);
    // les NVC reçus ou minés par le propriétaire ne sont jamais bloqués
    mineOn(c, owner.address);
    expect(() => mineOn(c, bob.address, [tx(owner, bob.address, 50_000n * UNIT + 10n * UNIT, 1)])).not.toThrow();
  });

  it('config de production : tout le premine est disponible immédiatement', async () => {
    const node = new NovaNode({ config: prod });
    const { app } = createApp(node);
    const r = (await request(app).get(`/api/address/${owner.address}`)).body;
    expect(r).toMatchObject({ balance: (12_600_000n * UNIT).toString(), spendable: (12_600_000n * UNIT).toString(), locked: '0' });
    expect(() => node.submitTx(tx(owner, wallet().address, 1_000_000n * UNIT, 0))).not.toThrow();
    node.close();
  });
});
