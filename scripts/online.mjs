// Met NovaCoin en ligne depuis ce PC : une seule adresse (port 4000) pour le site, l'API et le P2P,
// à exposer en HTTPS avec Tailscale Funnel. Usage : npm run online
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const node = process.execPath;
const nextBin = join(root, 'node_modules', 'next', 'dist', 'bin', 'next');
const run = (args, cwd, env = {}) => spawnSync(node, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });
const envFile = join(root, '.env');
// --render : hébergeur (build déjà fait par Render, port imposé, secrets dans les variables d'environnement)
const RENDER = process.argv.includes('--render');

// 1. Accès administrateur obligatoire : le site sera public
if (!RENDER && (!existsSync(envFile) || !/^ADMIN_PASSWORD_HASH=/m.test(readFileSync(envFile, 'utf8')))) {
  console.log('\n=== Étape 1/3 : création du compte administrateur ===\n');
  if (run(['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'src/admin-setup.ts'], join(root, 'backend')).status !== 0) process.exit(1);
}

// 2. Version rapide du site (compilée une fois, recompilée si le code a changé via `npm run build`)
if (!existsSync(join(root, 'frontend', '.next', 'BUILD_ID'))) {
  console.log('\n=== Étape 2/3 : préparation du site (1 à 3 minutes, une seule fois) ===\n');
  if (run([nextBin, 'build'], join(root, 'frontend')).status !== 0) process.exit(1);
}

// 3. Démarrage : site et nœud n'écoutent que sur cette machine ; seul le tunnel HTTPS les expose
console.log('\n=== Étape 3/3 : démarrage ===\n');
const procs = [
  spawn(node, [nextBin, 'start', '-H', '127.0.0.1', '-p', '3000'], { cwd: join(root, 'frontend'), stdio: 'inherit' }),
  spawn(node, ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'src/index.ts'], {
    cwd: join(root, 'backend'), stdio: 'inherit',
    env: {
      ...process.env, FRONTEND_PROXY: 'http://127.0.0.1:3000',
      ...(RENDER
        ? { HOST: '0.0.0.0', PORT: process.env.PORT ?? '10000', TRUST_PROXY_HOPS: '1', ADMIN_REQUIRED: '1' }
        : { HOST: '127.0.0.1', PORT: '4000', TRUST_PROXY: '1' }),
    },
  }),
];
// arrêt propre : on attend que le nœud ait fini d'enregistrer ses blocs (base permanente) avant de quitter
let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;
  setTimeout(() => process.exit(0), 25_000).unref();
  let left = procs.filter((p) => p.exitCode === null).length;
  if (!left) process.exit(0);
  for (const p of procs) { p.once('exit', () => { if (--left === 0) process.exit(0); }); p.kill('SIGTERM'); }
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', (code) => { if (code) { console.error('Un service s’est arrêté, arrêt de NovaCoin.'); stop(); } });

if (!RENDER) setTimeout(() => {
  console.log(`
============================================================
 NovaCoin tourne sur ce PC : http://localhost:4000/banque

 Pour le rendre accessible partout (une seule fois) :
   tailscale funnel --bg 4000
 puis ouvrez l'adresse https://….ts.net affichée.

 Gardez cette fenêtre ouverte. Ctrl + C pour arrêter.
============================================================`);
}, 4000);
