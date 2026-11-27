import { describe, expect, it } from 'vitest';
import { CONFIG, blockHash, keyPairFromMnemonic, newMnemonic, signBlockHash } from '@nova/shared';
import { Blockchain } from '../backend/src/core/blockchain';
import { NovaNode } from '../backend/src/node';
import { startAuthority } from '../backend/src/mining/authority';
import { TEST_CONFIG, mine, mineOn, tx, waitFor, wallet } from './helpers';

it('le minage classique reste valide à côté (décentralisation)', () => {
  const c = new Blockchain({ ...CONFIG, ...TEST_CONFIG, authorityPublicKey: auth.publicKey }), m = wallet();
  c.addBlock(signed(c, m.address));
  mineOn(c, m.address); // bloc miné par n'importe qui
  c.addBlock(signed(c, m.address));
  expect(c.height).toBe(3);
  expect(c.chain[2].signature).toBeUndefined();
  expect(() => c.validateChain(c.chain)).not.toThrow();
});

const auth = keyPairFromMnemonic(newMnemonic());
const cfg = { ...CONFIG, ...TEST_CONFIG, authorityPublicKey: auth.publicKey };
const signed = (c: Blockchain, to: string, key = auth.privateKey) => {
  const t = c.template(to, []);
  const hash = blockHash(t);
  return { ...t, hash, signature: signBlockHash(hash, key) };
};

describe('Proof of Authority (confirmation sans minage)', () => {
  it('bloc signé par l’autorité accepté sans preuve de travail ; chaîne mixte revalidée', () => {
    const c = new Blockchain({ ...cfg, initialDifficulty: 1e15, minDifficulty: 1e15 }); // minage impossible en pratique
    const owner = wallet();
    c.addBlock(signed(c, owner.address));
    c.addBlock(signed(c, owner.address));
    expect(c.height).toBe(2);
    expect(c.state.balance(owner.address)).toBe(2n * 50n * 100_000_000n);
    expect(() => c.validateChain(c.chain)).not.toThrow();
  });

  it('refuse : signature d’une autre clé, signature altérée, bloc modifié après signature, réseau sans autorité', () => {
    const c = new Blockchain({ ...cfg, initialDifficulty: 1e15, minDifficulty: 1e15 }), owner = wallet();
    const other = keyPairFromMnemonic(newMnemonic());
    expect(() => c.addBlock(signed(c, owner.address, other.privateKey))).toThrow(/signature d’autorité/);
    const b = signed(c, owner.address);
    expect(() => c.addBlock({ ...b, signature: b.signature!.replace(/^./, (x) => (x === '0' ? '1' : '0')) })).toThrow(/signature/);
    expect(() => c.addBlock({ ...b, miner: wallet().address })).toThrow(/hash incorrect|coinbase/);
    const noAuth = new Blockchain({ ...CONFIG, ...TEST_CONFIG });
    expect(() => noAuth.addBlock(signed(noAuth, owner.address))).toThrow(/autorité non activée/);
  });

  it('un virement est confirmé automatiquement en quelques secondes, sans mineur', async () => {
    const node = new NovaNode({ config: { ...TEST_CONFIG, authorityPublicKey: auth.publicKey } });
    const alice = wallet(), bob = wallet(), owner = wallet();
    node.submitBlock(mine(node.template(alice.address)), 'miner'); // alice a des NVC
    const stop = startAuthority(node, auth.privateKey, owner.address, 50);
    node.submitTx(tx(alice, bob.address, 700n, 0));
    await waitFor(() => node.chain.state.balance(bob.address) === 700n, 5000);
    expect(node.chain.tip.signature).toBeDefined();
    expect(node.mempool.txs.size).toBe(0);
    expect(node.chain.state.balance(owner.address)).toBeGreaterThan(0n); // récompense du bloc pour le propriétaire
    const h = node.chain.height;
    await new Promise((r) => setTimeout(r, 200));
    expect(node.chain.height).toBe(h); // pas de blocs vides sans transaction
    stop(); node.close();
  });
});
