/**
 * Configure (ou renouvelle) l'accès administrateur : mot de passe → hash Argon2id, nouveau secret 2FA TOTP.
 * Écrit uniquement le HASH dans .env (permissions 600). Relancer ce script = rotation des secrets ;
 * les sessions admin existantes sont invalidées au redémarrage du nœud.
 * Usage : npm run admin:setup
 */
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { passwordProblems, pwnedCount } from '@nova/shared';
import { hashPassword } from './security/hash';
import { newTotpSecret, otpauthUri } from './security/totp';

const ENV = fileURLToPath(new URL('../../.env', import.meta.url));

/** Lecture masquée (rien n'est affiché ni conservé dans l'historique du terminal). */
function ask(question: string, hidden: boolean): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
  if (hidden) out._writeToOutput = (s: string) => { if (s.includes(question)) out.output.write(s); };
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a); }));
}

/** Remplace ou ajoute des variables dans .env sans toucher aux autres lignes. */
export function upsertEnv(content: string, vars: Record<string, string>): string {
  const lines = content.split('\n').filter((l) => !Object.keys(vars).some((k) => l.startsWith(`${k}=`)) && !l.startsWith('ADMIN_TOKEN='));
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  for (const [k, v] of Object.entries(vars)) lines.push(`${k}='${v}'`);
  return lines.join('\n') + '\n';
}

async function main() {
  console.log('Configuration du compte administrateur NovaCoin (mot de passe + double authentification)\n');
  let pw = '';
  for (;;) {
    pw = await ask('Nouveau mot de passe admin (12 caractères min., une phrase est idéale) : ', true);
    const problems = passwordProblems(pw, ['admin', 'novacoin']);
    if (problems.length) { console.log('  ✗ Refusé : ' + problems.join(' ; ')); continue; }
    const leaks = await pwnedCount(pw);
    if (leaks) { console.log(`  ✗ Refusé : ce mot de passe apparaît ${leaks} fois dans des fuites de données connues.`); continue; }
    if (leaks === null) console.log('  ! Vérification des fuites indisponible (hors ligne) : on continue.');
    if ((await ask('Confirmez le mot de passe : ', true)) !== pw) { console.log('  ✗ Les mots de passe ne correspondent pas.'); continue; }
    break;
  }
  process.stdout.write('Calcul du hash Argon2id… ');
  const hash = await hashPassword(pw);
  pw = '';
  const secret = newTotpSecret();
  if (process.argv.includes('--print')) {
    // hébergeur (Render…) : à coller dans ses variables d'environnement, rien n'est écrit sur ce PC
    console.log('ok\n\nCopiez ces 2 valeurs dans Render → Environment (sans les guillemets) :\n');
    console.log(`  ADMIN_PASSWORD_HASH = ${hash}`);
    console.log(`  ADMIN_TOTP_SECRET   = ${secret}\n`);
    console.log(`Ajoutez la clé ${secret} dans votre application d’authentification (Google Authenticator…).`);
    return;
  }
  const current = existsSync(ENV) ? readFileSync(ENV, 'utf8') : '';
  writeFileSync(ENV, upsertEnv(current, { ADMIN_PASSWORD_HASH: hash, ADMIN_TOTP_SECRET: secret }), { mode: 0o600 });
  chmodSync(ENV, 0o600);
  console.log('ok\n');
  console.log('Ajoutez maintenant NovaCoin dans votre application d’authentification (Google Authenticator, Aegis, Authy…) :');
  console.log(`  • scannez le QR code affiché ensuite, ou saisissez la clé : ${secret}`);
  console.log(`  • lien : ${otpauthUri(secret)}`);
  console.log('\nRedémarrez le nœud pour appliquer (sudo systemctl restart nova-node). Les anciennes sessions admin seront fermées.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(e.message); process.exit(1); });
