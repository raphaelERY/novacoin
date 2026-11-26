// Worker de minage : recherche d'un nonce tel que sha256(prefix + nonce) <= target.
// En JS pur (node:crypto) pour démarrer sans chargeur TypeScript dans le thread.
import { parentPort } from 'node:worker_threads';
import { createHash } from 'node:crypto';

const BATCH = 20000;
let job = null;
let nonce = 0;
let running = false;

parentPort.on('message', (m) => {
  if (m.type === 'job') { job = m; nonce = m.start; if (!running) { running = true; setImmediate(work); } }
  else if (m.type === 'stop') job = null;
});

function work() {
  if (!job) { running = false; return; }
  const { prefix, target, step, id } = job;
  for (let i = 0; i < BATCH; i++) {
    const hash = createHash('sha256').update(prefix + nonce).digest('hex');
    // comparaison lexicographique valable : hex minuscule de même longueur (64)
    if (hash <= target) {
      parentPort.postMessage({ type: 'found', id, nonce, hash, hashes: i + 1 });
      job = null; running = false;
      return;
    }
    nonce += step;
  }
  parentPort.postMessage({ type: 'progress', id, hashes: BATCH });
  setImmediate(work); // laisse passer les messages (nouveau job / stop)
}
