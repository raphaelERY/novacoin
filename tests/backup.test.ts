import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { CONFIG } from '@nova/shared';
import { Blockchain } from '../backend/src/core/blockchain';
import { Store } from '../backend/src/db/store';
import { backupDb } from '../backend/src/backup';
import { TEST_CONFIG, mineOn, wallet } from './helpers';

describe('sauvegarde', () => {
  it('copie la chaîne pendant que le nœud tourne et la restaure à l’identique', () => {
    const base = `/tmp/nova-bk-${process.pid}-${Date.now()}`;
    const cfg = { ...CONFIG, ...TEST_CONFIG };
    const store = new Store(`${base}/node.db`), chain = new Blockchain(cfg, store), m = wallet();
    for (let i = 0; i < 3; i++) mineOn(chain, m.address);
    let file = '';
    for (let i = 0; i < 4; i++) file = backupDb(`${base}/node.db`, `${base}/backups`, 2); // base toujours ouverte
    expect(readdirSync(`${base}/backups`)).toHaveLength(2);
    const restored = new Blockchain(cfg, new Store(file));
    expect(restored.height).toBe(3);
    expect(restored.tip.hash).toBe(chain.tip.hash);
    expect(restored.state.balance(m.address)).toBe(chain.state.balance(m.address));
  });
});
