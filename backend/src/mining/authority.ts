import { blockHash, signBlockHash } from '@nova/shared';
import type { NovaNode } from '../node';

/**
 * Proof of Authority : dès qu'une transaction attend, le nœud qui détient la clé d'autorité
 * crée un bloc et le signe (aucun calcul de minage). La récompense du bloc va à `rewardTo`.
 */
export function startAuthority(node: NovaNode, privateKey: string, rewardTo: string, delayMs = 1500) {
  let timer: NodeJS.Timeout | null = null;
  const produce = () => {
    timer = null;
    // un bloc par tour, tant qu'il reste des transactions valides en attente
    if (!node.mempool.txs.size) return;
    const tpl = node.template(rewardTo);
    if (tpl.transactions.length < 2) return; // rien d'incluable (ex. nonce manquant) : on attend
    const hash = blockHash(tpl);
    try {
      node.submitBlock({ ...tpl, hash, signature: signBlockHash(hash, privateKey) }, 'miner');
    } catch (e) {
      console.error('[autorité] bloc refusé :', (e as Error).message);
      return;
    }
    if (node.mempool.txs.size) schedule();
  };
  const schedule = () => { timer ??= setTimeout(produce, delayMs); };
  const onEvent = (e: { type: string }) => { if (e.type === 'tx') schedule(); };
  node.on('event', onEvent);
  schedule();
  return () => { node.off('event', onEvent); if (timer) clearTimeout(timer); };
}
