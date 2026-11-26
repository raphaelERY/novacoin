import { describe, expect, it } from 'vitest';
import { newNode, tx, waitFor, wallet } from './helpers';

describe('mineur (worker threads)', () => {
  it('mine de vrais blocs avec plusieurs threads et inclut les transactions', async () => {
    const n = newNode(), m = wallet(), bob = wallet();
    n.miner.start(m.address, 2);
    await waitFor(() => n.chain.height >= 2);
    n.submitTx(tx(m, bob.address, 100n, 0));
    await waitFor(() => n.chain.state.balance(bob.address) === 100n);
    n.miner.stop();
    const st = n.miner.status();
    expect(st.running).toBe(false);
    expect(st.mined.length).toBeGreaterThanOrEqual(3);
    expect(st.totalHashes).toBeGreaterThan(0);
    expect(() => n.chain.validateChain(n.chain.chain)).not.toThrow();
    expect(() => n.miner.start('bad')).toThrow();
    n.close();
  });
});
