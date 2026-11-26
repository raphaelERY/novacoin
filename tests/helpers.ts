import { blockHash, keyPairFromMnemonic, meetsTarget, newMnemonic, signTransaction, type Block } from '@nova/shared';
import { NovaNode } from '../backend/src/node';
import type { Blockchain } from '../backend/src/core/blockchain';

/** Config de test : difficulté très basse pour miner en quelques ms. */
export const TEST_CONFIG = { initialDifficulty: 50, minDifficulty: 10, targetBlockTime: 1, halvingInterval: 5, initialReward: 50, premineAmount: 0 };

export const newNode = (peers: string[] = []) => new NovaNode({ config: TEST_CONFIG, peers });
export const wallet = () => keyPairFromMnemonic(newMnemonic());

/** Mine dans le thread principal (tests uniquement). */
export function mine(block: Block): Block {
  for (let nonce = 0; ; nonce++) {
    const hash = blockHash({ ...block, nonce });
    if (meetsTarget(hash, block.difficulty)) return { ...block, nonce, hash };
  }
}

export function mineOn(chain: Blockchain, miner: string, txs = [] as Block['transactions']) {
  const b = mine(chain.template(miner, txs));
  chain.addBlock(b);
  return b;
}

export function tx(from: ReturnType<typeof wallet>, to: string, amount: bigint, nonce: number, fee = 1000n) {
  return signTransaction({ from: from.address, to, amount: amount.toString(), fee: fee.toString(), nonce, timestamp: Date.now() }, from.privateKey);
}

export const waitFor = async (cond: () => boolean, ms = 20000) => {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 25));
  }
};
