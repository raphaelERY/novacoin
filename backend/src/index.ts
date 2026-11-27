import { fileURLToPath } from 'node:url';
import { NovaNode } from './node';
import { createApp } from './api/server';
import { initAudit } from './security/audit';
import { Store } from './db/store';
import { PgMirror } from './db/mirror';
import { startAuthority } from './mining/authority';
import { CONFIG, keyPairFromMnemonic, keyPairFromPrivateKey, newMnemonic } from '@nova/shared';

// Charge ../.env (racine du projet) si présent, sans dépendance supplémentaire.
try { process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url))); } catch { /* pas de .env */ }

/** Valeurs collées dans un tableau de bord (Render…) : espaces, retours à la ligne et guillemets parasites retirés. */
const cleanSecret = (v?: string) => v?.trim().replace(/^(['"])(.*)\1$/s, '$2').trim() || undefined;

const PORT = Number(process.env.PORT ?? 4000);
// en production derrière Caddy : HOST=127.0.0.1 pour que le port 4000 ne soit jamais exposé directement
const HOST = process.env.HOST || '0.0.0.0';
initAudit(process.env.AUDIT_LOG ?? fileURLToPath(new URL('../../data/audit.log', import.meta.url)));
const dbPath = process.env.DB_PATH ?? fileURLToPath(new URL('../../data/node.db', import.meta.url));

// Render efface son disque à chaque mise en veille : sans base permanente, la chaîne serait perdue.
// On refuse donc de démarrer plutôt que de tourner sans sauvegarde (Render garde alors l'ancienne version en ligne).
if (process.env.RENDER === 'true' && !process.env.DATABASE_URL) {
  console.error('[pg] DATABASE_URL manquante : ajoutez l’adresse Neon dans Render → Environment. Démarrage refusé pour ne perdre aucun bloc.');
  process.exit(1);
}

// Hébergeur sans disque permanent (Render gratuit) : la chaîne est restaurée depuis PostgreSQL (Neon)
const mirror = process.env.DATABASE_URL ? new PgMirror(process.env.DATABASE_URL) : null;
let saved = 0;
if (mirror) {
  await mirror.init();
  const blocks = await mirror.load();
  saved = blocks.length;
  const local = new Store(dbPath);
  if (local.loadBlocks().length < blocks.length) local.writeBlocks(blocks); // revalidée entièrement par Blockchain
  for (const { key, value } of await mirror.loadKv()) local.kvSet(key, value, false); // boutique
  local.close();
  console.log(`[pg] ${blocks.length} blocs restaurés depuis la base permanente`);
}

// Proof of Authority : sur Render (ou AUTHORITY=1), ce nœud confirme les transactions en signant les blocs.
// La clé est créée une seule fois puis conservée dans la base permanente : elle ne doit jamais changer.
let authorityKey: string | undefined;
let authorityNew = false;
let poolKey: string | undefined;
let poolNew = false;
if (process.env.RENDER === 'true' || process.env.AUTHORITY === '1') {
  const local = new Store(dbPath);
  authorityKey = local.kvGet('authority:key');
  if (!authorityKey) { authorityKey = keyPairFromMnemonic(newMnemonic()).privateKey; local.kvSet('authority:key', authorityKey, false); authorityNew = true; }
  poolKey = local.kvGet('pool:key'); // portefeuille du pool de minage, créé une seule fois
  if (!poolKey) { poolKey = keyPairFromMnemonic(newMnemonic()).privateKey; local.kvSet('pool:key', poolKey, false); poolNew = true; }
  local.close();
}
const peers = (process.env.PEERS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/** PC d'un mineur : récupère la clé publique d'autorité auprès du nœud auquel il se connecte (blocs signés reconnus). */
async function fetchAuthorityKey(): Promise<string> {
  // le pair peut être en train de démarrer (Render endormi) : on réessaie pendant ~3 min avant d'abandonner
  for (let attempt = 0; attempt < 36 && peers.length; attempt++) {
    if (attempt) { if (attempt === 1) console.log('[autorité] pair injoignable, nouvel essai toutes les 5 s…'); await new Promise((r) => setTimeout(r, 5000)); }
    for (const p of peers) {
    try {
      const u = new URL(p.replace(/^ws/, 'http'));
      const info = await (await fetch(`${u.origin}/api/info`, { signal: AbortSignal.timeout(90_000) })).json();
      const k = info?.config?.authorityPublicKey;
      if (typeof k === 'string' && /^[0-9a-f]{64}$/.test(k)) { console.log(`[autorité] clé publique du réseau récupérée auprès de ${u.host}`); return k; }
    } catch { /* pair injoignable : on essaie le suivant */ }
    }
  }
  return '';
}
const authorityPublicKey = authorityKey ? keyPairFromPrivateKey(authorityKey).publicKey : (process.env.AUTHORITY_PUBLIC_KEY ?? (await fetchAuthorityKey()));

const node = new NovaNode({
  config: { authorityPublicKey },
  dbPath,
  peers,
});
const { server } = createApp(node, {
  poolKey,
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
  rateLimitPerMin: Number(process.env.RATE_LIMIT_PER_MIN ?? 600),
  txPerMin: Number(process.env.TX_PER_MIN ?? 30),
  // TRUST_PROXY=1 : proxy local (Caddy, tunnel) ; TRUST_PROXY_HOPS=n : proxys de l'hébergeur (Render = 1)
  trustProxy: process.env.TRUST_PROXY_HOPS ? Number(process.env.TRUST_PROXY_HOPS) : process.env.TRUST_PROXY === '1',
  frontendUrl: process.env.FRONTEND_PROXY || undefined,
  shop: {
    shopKey: cleanSecret(process.env.SHOP_PRIVATE_KEY),
    payTo: cleanSecret(process.env.SHOP_PAY_TO),
    paypal: process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET
      ? { clientId: cleanSecret(process.env.PAYPAL_CLIENT_ID)!, secret: cleanSecret(process.env.PAYPAL_CLIENT_SECRET)!, live: process.env.PAYPAL_ENV === 'live' }
      : undefined,
  },
  admin: {
    passwordHash: cleanSecret(process.env.ADMIN_PASSWORD_HASH),
    totpSecret: cleanSecret(process.env.ADMIN_TOTP_SECRET),
    secureCookie: process.env.COOKIE_SECURE !== '0',
    // en ligne sans admin configuré : actions admin interdites (et non ouvertes à tous)
    required: process.env.ADMIN_REQUIRED === '1' || process.env.RENDER === 'true',
  },
});
// les secrets ne restent pas dans l'environnement du processus (lisible par les workers)
delete process.env.ADMIN_PASSWORD_HASH;
delete process.env.ADMIN_TOTP_SECRET;
delete process.env.SHOP_PRIVATE_KEY;
delete process.env.PAYPAL_CLIENT_SECRET;
if (process.env.ADMIN_TOKEN) console.warn('[sécurité] ADMIN_TOKEN est obsolète et ignoré : lancez npm run admin:setup');

if (mirror) {
  if (node.chain.chain.length > saved) mirror.save(node.chain.chain.slice(saved)); // genesis ou blocs non encore copiés
  node.chain.on('block', (b) => mirror.save([b]));
  node.store.kvListener = (k, v) => mirror.saveKv(k, v);
  if (authorityNew) mirror.saveKv('authority:key', authorityKey!);
  if (poolNew) mirror.saveKv('pool:key', poolKey!);
  node.chain.on('reorg', ({ fork }: { fork: number }) => mirror.save(node.chain.chain.slice(fork)));
}

node.on('event', (e) => {
  if (e.type === 'block') console.log(`[chain] bloc #${e.height} ${e.hash.slice(0, 16)}… (${e.origin})`);
  if (e.type === 'reorg') console.log(`[chain] réorganisation → hauteur ${e.height}`);
});

server.listen(PORT, HOST, () => {
  console.log(`NovaCoin node — API http://localhost:${PORT}/api  P2P ws://localhost:${PORT}/p2p`);
  console.log(`Hauteur ${node.chain.height}, genesis ${node.chain.chain[0].hash.slice(0, 16)}…`);
  console.log('⚠  Blockchain expérimentale, non auditée : ne pas utiliser avec des fonds réels.');
  // minage automatique au démarrage (hébergeur qui s'endort : sans ça les virements ne seraient jamais confirmés)
  if (authorityKey) {
    startAuthority(node, authorityKey, cleanSecret(process.env.SHOP_PAY_TO) ?? CONFIG.premineAddress);
    console.log(`[autorité] confirmation automatique des transactions active (clé publique ${authorityPublicKey.slice(0, 16)}…)`);
  }
  if (process.env.MINER_ADDRESS && process.env.RENDER === 'true') {
    console.warn('[miner] MINER_ADDRESS ignorée : le règlement de Render interdit le minage. Minez depuis un PC.');
  } else if (process.env.MINER_ADDRESS) {
    try { node.miner.start(process.env.MINER_ADDRESS.trim(), Number(process.env.MINER_THREADS ?? 1)); console.log('[miner] minage automatique démarré'); }
    catch (e) { console.error('[miner] MINER_ADDRESS invalide :', (e as Error).message); }
  }
});

const shutdown = async () => {
  setTimeout(() => process.exit(0), 20_000).unref();
  node.miner.stop();
  await mirror?.flush(); // ne rien perdre avant l'endormissement du serveur
  await mirror?.close();
  node.close();
  server.close(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
