#!/usr/bin/env node
// NovaCoin — mineur à télécharger. Un seul fichier, aucune dépendance : il faut seulement Node.js 18 ou plus.
// Lancement : double-clic sur lancer-mineur.bat (Windows) ou « node nova-miner.mjs ».
// Le nœud envoie le travail (en-tête du prochain bloc), ce programme cherche le nonce et renvoie la solution.
// Le nœud revérifie tout : un résultat faux est simplement refusé.
import { createHash } from 'node:crypto';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const sha = (s) => createHash('sha256').update(s).digest('hex');

if (!isMainThread) {
  // Travailleur : teste les nonces start, start+step, … et compare le hash à la cible (hex de même longueur → ordre lexical)
  let job = null;
  parentPort.on('message', (m) => { job = m; });
  const loop = () => {
    if (!job) return setTimeout(loop, 50);
    const { prefix, target, start, step, id } = job;
    let n = start, done = 0;
    const until = Date.now() + 250;
    while (Date.now() < until) {
      for (let k = 0; k < 2000; k++, n += step, done++) {
        if (sha(prefix + n) <= target) { parentPort.postMessage({ found: n, id, done }); job = null; return setImmediate(loop); }
      }
    }
    if (job && job.id === id) job.start = n; // un nouveau travail reçu entre-temps garde son propre départ
    parentPort.postMessage({ done });
    setImmediate(loop);
  };
  loop();
} else {
  const CONF = fileURLToPath(new URL('./nova-miner.json', import.meta.url));
  const DEFAULT_NODE = 'https://novacoin-k283.onrender.com';
  const validAddress = (a) => /^nvc[0-9a-f]{48}$/.test(a) && sha(a.slice(3, 43)).slice(0, 8) === a.slice(43);
  const load = () => { try { return JSON.parse(readFileSync(CONF, 'utf8')); } catch { return {}; } };
  const save = (c) => { try { writeFileSync(CONF, JSON.stringify(c, null, 2)); } catch { /* dossier en lecture seule */ } };
  const fmt = (h) => h >= 1e6 ? `${(h / 1e6).toFixed(2)} MH/s` : h >= 1e3 ? `${(h / 1e3).toFixed(1)} kH/s` : `${Math.round(h)} H/s`;
  const MAX = 2n ** 256n - 1n;
  const targetHex = (d) => (MAX / BigInt(d)).toString(16).padStart(64, '0');

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const conf = { node: DEFAULT_NODE, threads: Math.max(1, availableParallelism() - 1), mode: 'pool', ...load() };
  console.log('\n  N O V A   —   Mineur NovaCoin (NVC)\n  ─────────────────────────────────────');
  for (;;) {
    console.log(`\n  Adresse de récompense : ${conf.address ?? '(aucune)'}\n  Cœurs utilisés        : ${conf.threads} sur ${availableParallelism()}\n  Nœud                  : ${conf.node}\n  Mode                  : ${conf.mode === 'pool' ? 'pool (gains réguliers, partagés)' : 'solo (bloc entier, plus rare)'}\n`);
    console.log(`  1. Démarrer le minage\n  2. Changer l’adresse qui reçoit les NVC\n  3. Changer le nombre de cœurs\n  4. Changer le nœud\n  5. Passer en mode ${conf.mode === 'pool' ? 'solo' : 'pool'}\n  6. Quitter`);
    const c = (await rl.question('\n  Votre choix : ')).trim();
    if (c === '6') process.exit(0);
    if (c === '5') { conf.mode = conf.mode === 'pool' ? 'solo' : 'pool'; save(conf); continue; }
    if (c === '2' || (c === '1' && !conf.address)) {
      const a = (await rl.question('  Adresse NVC (nvc…, visible dans la banque → Profil) : ')).trim().toLowerCase();
      if (validAddress(a)) { conf.address = a; save(conf); console.log('  ✓ Adresse enregistrée.'); } else { console.log('  ✗ Adresse invalide (51 caractères commençant par nvc).'); continue; }
      if (c === '2') continue;
    }
    if (c === '3') { const n = Number(await rl.question(`  Nombre de cœurs (1 à ${availableParallelism()}) : `)); if (Number.isInteger(n) && n >= 1 && n <= availableParallelism()) { conf.threads = n; save(conf); } continue; }
    if (c === '4') { const u = (await rl.question('  Adresse du nœud (https://…) : ')).trim().replace(/\/+$/, ''); if (/^https?:\/\/\S+$/.test(u)) { conf.node = u; save(conf); } continue; }
    if (c === '1') break;
  }
  rl.close();

  const workers = Array.from({ length: conf.threads }, () => new Worker(fileURLToPath(import.meta.url)));
  let id = null, count = 0, rate = 0, found = 0, shares = 0, height = 0, diff = 0, status = 'connexion…', last = Date.now();
  const api = async (path, init) => {
    const r = await fetch(conf.node + '/api' + path, { ...init, headers: { 'content-type': 'application/json' } });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
    return body;
  };
  const fetchWork = async () => {
    try {
      const pool = conf.mode === 'pool';
      const w = await api(`/${pool ? 'pool' : 'mining'}/work?address=${conf.address}&hashrate=${Math.round(rate)}&threads=${conf.threads}`);
      const h = w.header;
      id = w.id; height = h.height; diff = pool ? w.shareDifficulty : h.difficulty; status = pool ? 'minage en pool' : 'minage en solo';
      const prefix = [h.height, h.previousHash, h.timestamp, h.merkleRoot, h.difficulty, h.miner, ''].join('|');
      const target = targetHex(diff), base = Math.floor(Math.random() * 1e12);
      workers.forEach((wk, i) => wk.postMessage({ prefix, target, start: base + i, step: conf.threads, id }));
    } catch (e) { status = `nœud injoignable (${e.message}), nouvel essai…`; }
  };
  for (const wk of workers) wk.on('message', async (m) => {
    count += m.done;
    if (m.found === undefined || m.id !== id) return;
    id = null; // un seul envoi par travail
    try {
      if (conf.mode === 'pool') { const r = await api('/pool/submit', { method: 'POST', body: JSON.stringify({ id: m.id, nonce: m.found }) }); shares++; if (r.block) { found++; console.log(`\n  ★ Le pool a trouvé le bloc #${r.block} grâce à votre part ! Récompense partagée entre les mineurs.`); } }
      else { const r = await api('/mining/submit', { method: 'POST', body: JSON.stringify({ id: m.id, nonce: m.found }) }); found++; console.log(`\n  ★ Bloc #${r.height} trouvé ! +${Number(r.reward) / 1e8} NVC`); }
    }
    catch (e) { console.log(`\n  · Solution non retenue (${e.message})`); }
    fetchWork();
  });
  await fetchWork();
  setInterval(fetchWork, 15_000); // nouveau travail régulier : nouvelles transactions, bloc trouvé par un autre
  setInterval(() => {
    const now = Date.now(); rate = count / ((now - last) / 1000); count = 0; last = now;
    const eta = rate > 0 ? Math.round(diff / rate) : 0;
    process.stdout.write(`\r  ${fmt(rate).padEnd(11)} · bloc #${height} · difficulté ${diff.toLocaleString('fr-FR')} · ~${eta < 120 ? eta + ' s' : Math.round(eta / 60) + ' min'}/${conf.mode === 'pool' ? 'part' : 'bloc'} · ${conf.mode === 'pool' ? `parts : ${shares} · ` : ''}blocs : ${found} · ${status}      `);
  }, 2000);
  console.log(`\n  Minage vers ${conf.address} avec ${conf.threads} cœur(s). Suivi en direct : banque → accueil → « Mon minage ».\n  Ctrl+C pour arrêter.\n`);
}
