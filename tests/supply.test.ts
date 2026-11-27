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
    const c = new Blockchain({ ...prod, vestingPerPeriod: 0 }), bob = wallet();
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

  it('vesting : 1 M NVC libéré tous les 30 jours à partir de la date d’activation, vérifié dans les blocs', () => {
    const start = Date.now() - 45 * DAY; // 2 tranches libérées (jour 0 et jour 30)
    const cfg = { ...prod, vestingStart: start, vestingPerPeriod: 1_000_000 };
    expect(lockedPremine(cfg, start - 1)).toBe(0n); // avant activation : rien de bloqué (le passé reste valide)
    expect(lockedPremine(cfg, start)).toBe(11_600_000n * UNIT);
    expect(lockedPremine(cfg, start + 30 * DAY)).toBe(10_600_000n * UNIT);
    expect(lockedPremine(cfg, start + 12 * 30 * DAY)).toBe(0n); // 13e tranche : le reste (0,6 M)
    const c = new Blockchain(cfg), bob = wallet();
    // 2 M libérés : dépenser plus est refusé par le consensus
    expect(() => mineOn(c, bob.address, [tx(owner, bob.address, 2_000_000n * UNIT, 0)])).toThrow(/bloqué/);
    mineOn(c, bob.address, [tx(owner, bob.address, 1_900_000n * UNIT, 0)]);
    expect(c.state.balance(bob.address)).toBe(1_900_000n * UNIT + 20n * UNIT + 1000n);
    // les NVC reçus ou minés par le propriétaire ne sont jamais bloqués
    mineOn(c, owner.address);
    expect(() => mineOn(c, bob.address, [tx(owner, bob.address, 100_000n * UNIT + 10n * UNIT, 1)])).not.toThrow();
  });

  it('activation sans casser le passé : une chaîne où le premine a été dépensé avant la date reste valide', () => {
    const before = new Blockchain({ ...prod, vestingPerPeriod: 0 }), bob = wallet();
    mineOn(before, bob.address, [tx(owner, bob.address, 5_000_000n * UNIT, 0)]); // dépense avant activation
    const after = new Blockchain({ ...prod, vestingStart: Date.now() + DAY, vestingPerPeriod: 1_000_000 });
    expect(() => after.validateChain(before.chain)).not.toThrow();
  });

  it('config de production : le premine est disponible jusqu’à l’activation du blocage', async () => {
    const node = new NovaNode({ config: { ...prod, vestingStart: Date.now() + DAY } });
    const { app } = createApp(node);
    const r = (await request(app).get(`/api/address/${owner.address}`)).body;
    expect(r).toMatchObject({ balance: (12_600_000n * UNIT).toString(), spendable: (12_600_000n * UNIT).toString(), locked: '0' });
    expect(() => node.submitTx(tx(owner, wallet().address, 1_000_000n * UNIT, 0))).not.toThrow();
    node.close();
  });
});
