// Met en vente les 50 serpents (nft/serpents/*.webp) : 1 NFT unique par serpent, 1 NVC ou 0,99 €.
// Usage : npm run nft:serpents -- https://votre-site.onrender.com
// Demande le mot de passe admin et le code 2FA ; relançable sans créer de doublon.
import { readdirSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const site = (process.argv[2] ?? '').replace(/\/+$/, '');
if (!/^https?:\/\/[^\s/]+$/.test(site)) { console.error('Usage : npm run nft:serpents -- https://votre-site.onrender.com'); process.exit(1); }
const PRICE_NVC = '100000000'; // 1 NVC
const PRICE_EUR_CENTS = 99;

/** Saisie masquée dans un terminal (le mot de passe ne s'affiche pas). */
let piped; // entrée non interactive (tests) : lignes lues d'un coup
function ask(question, hidden) {
  if (!process.stdin.isTTY) { piped ??= readFileSync(0, 'utf8').split(/\r?\n/); return Promise.resolve((piped.shift() ?? '').trim()); }
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
  if (hidden && process.stdin.isTTY) rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); };
  return new Promise((r) => rl.question(question, (a) => { rl.close(); if (hidden && process.stdin.isTTY) process.stdout.write('\n'); r(a.trim()); }));
}

let cookie = '';
async function call(path, body) {
  const res = await fetch(`${site}/api${path}`, {
    method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Erreur ${res.status}`);
  return data;
}

console.log(`Connexion à ${site} (le serveur peut mettre ~1 min à se réveiller)…`);
await call('/info').catch(() => call('/info'));
const password = await ask('Mot de passe administrateur : ', true);
const code = (await ask('Code 2FA (Google Authenticator) : ', false)).replace(/\D/g, ''); // « 837 157 » → « 837157 »
try { await call('/admin/login', { password, code }); }
catch (e) {
  console.error(`\n✗ Connexion refusée : ${e.message}.`);
  console.error('  Vérifiez le mot de passe admin, le code à 6 chiffres (il change toutes les 30 s)');
  console.error('  et que Render a bien redémarré après la mise à jour de ADMIN_PASSWORD_HASH / ADMIN_TOTP_SECRET.');
  process.exit(1);
}
console.log('Connecté en administrateur.\n');

const files = readdirSync(join(root, 'nft', 'serpents')).filter((f) => f.endsWith('.webp')).sort();
let added = 0, skipped = 0;
for (const f of files) {
  const n = f.match(/(\d+)/)[1];
  const data = readFileSync(join(root, 'nft', 'serpents', f)).toString('base64');
  try {
    const { hash } = await call('/shop/images', { data });
    await call('/shop/items', {
      name: `Serpent n°${n}`, collection: `Nova Serpents n°${n}`, image: hash, supply: 1,
      description: `Serpent n°${n} de la collection Nova Serpents (50 pièces uniques). Un seul exemplaire existe.`,
      priceEurCents: PRICE_EUR_CENTS, priceNvc: PRICE_NVC,
    });
    added++; console.log(`  ✓ Serpent n°${n}`);
  } catch (e) {
    if (/existe déjà/.test(e.message)) { skipped++; console.log(`  · Serpent n°${n} déjà en vente`); }
    else { console.error(`  ✗ Serpent n°${n} : ${e.message}`); process.exitCode = 1; }
  }
}
await call('/admin/logout', {}).catch(() => {});
console.log(`\nTerminé : ${added} ajouté(s), ${skipped} déjà présent(s). Boutique : ${site}/nft`);
