// `npm start` : sur Render (variable RENDER=true posée par Render), une seule adresse pour le site,
// la banque et l'API ; ailleurs, site (port 3000) et nœud (port 4000) séparés comme avant.
import { spawn } from 'node:child_process';

if (process.env.RENDER === 'true') {
  process.argv.push('--render');
  await import('./online.mjs');
} else {
  const cmd = 'npx concurrently -k -n node,web "npm -w @nova/backend run start" "npm -w @nova/frontend run start"';
  spawn(cmd, { stdio: 'inherit', shell: true }).on('exit', (c) => process.exit(c ?? 0));
}
