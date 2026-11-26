import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { openVault, passwordProblems, pwnedCount, sealVault, type VaultV1 } from '@nova/shared';
import { createApp } from '../backend/src/api/server';
import { hashPassword, isPhc, verifyPassword } from '../backend/src/security/hash';
import { base32Encode, hotp, newTotpSecret, verifyTotp } from '../backend/src/security/totp';
import { upsertEnv } from '../backend/src/admin-setup';
import { newNode, wallet } from './helpers';

const FAST = { m: 19_456, t: 1, p: 1 }; // paramètres minimaux autorisés, pour accélérer les tests
const ADMIN_PW = 'correct horse battery staple 2026';

describe('mots de passe : hachage Argon2id', () => {
  it('format PHC Argon2id, sel unique, jamais le mot de passe en clair', async () => {
    const [a, b] = [await hashPassword(ADMIN_PW, FAST), await hashPassword(ADMIN_PW, FAST)];
    expect(a).toMatch(/^\$argon2id\$v=19\$m=19456,t=1,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
    expect(a).not.toBe(b); // sel aléatoire différent à chaque hash
    expect(a).not.toContain(ADMIN_PW);
    expect(await verifyPassword(ADMIN_PW, a)).toBe(true);
    expect(await verifyPassword(ADMIN_PW + ' ', a)).toBe(false);
    expect(await verifyPassword(ADMIN_PW, a.replace('m=19456', 'm=1024'))).toBe(false); // hash affaibli refusé
    expect(await verifyPassword(ADMIN_PW, 'plaintext')).toBe(false);
  });

  it('pas de troncature silencieuse : un seul caractère de différence à la fin d’un long mot de passe change tout', async () => {
    const long = 'x'.repeat(900);
    const h = await hashPassword(long + 'a', FAST);
    expect(await verifyPassword(long + 'b', h)).toBe(false);
    expect(await verifyPassword(long + 'a', h)).toBe(true);
  });

  it('politique : mots de passe faibles refusés, phrases de passe longues acceptées', () => {
    for (const weak of ['', 'court', 'motdepasse123', 'aaaaaaaaaaaaaa', 'abababababab']) expect(passwordProblems(weak)).not.toHaveLength(0);
    expect(passwordProblems('le chat de ma voisine mange des croissants à 7h')).toHaveLength(0);
    expect(passwordProblems('ma super adresse nvc4b6a063f', ['nvc4b6a063f'])).not.toHaveLength(0);
    expect(passwordProblems('y'.repeat(1025))).toContain('au plus 1024 caractères');
  });

  it('mots de passe compromis (k-anonymat : seul un préfixe de 5 caractères du SHA-1 est envoyé)', async () => {
    const urls: string[] = [];
    // SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
    const fake = (async (u: string) => { urls.push(u); return new Response('1E4C9B93F3F0682250B6CF8331B7EE68FD8:9545824\nAAAA:1'); }) as typeof fetch;
    expect(await pwnedCount('password', fake)).toBe(9545824);
    expect(urls[0]).toBe('https://api.pwnedpasswords.com/range/5BAA6');
    expect(await pwnedCount('autre chose de très original', fake)).toBe(0);
    expect(await pwnedCount('x', (async () => { throw new Error('offline'); }) as typeof fetch)).toBeNull();
  });
});

describe('2FA TOTP (RFC 6238)', () => {
  it('vecteurs officiels RFC 6238 (SHA-1)', () => {
    const secret = Buffer.from('12345678901234567890');
    expect(hotp(secret, Math.floor(59 / 30), 8)).toBe('94287082');
    expect(hotp(secret, Math.floor(1111111109 / 30), 8)).toBe('07081804');
    expect(hotp(secret, Math.floor(2000000000 / 30), 8)).toBe('69279037');
  });

  it('fenêtre ±30 s, refus des codes expirés et des rejeux', () => {
    const s = newTotpSecret();
    const now = 1_800_000_000_000, step = Math.floor(now / 30_000);
    const code = hotp(Buffer.from(base32Decode(s)), step);
    expect(verifyTotp(s, code, -1, now)).toBe(step);
    expect(verifyTotp(s, code, step, now)).toBeNull(); // rejeu
    expect(verifyTotp(s, code, -1, now + 120_000)).toBeNull(); // expiré
    expect(verifyTotp(s, '12345', -1, now)).toBeNull();
  });
});
import { base32Decode } from '../backend/src/security/totp';

describe('coffre du wallet (navigateur) : Argon2id + AES-256-GCM', () => {
  it('chiffre la clé, ne contient ni clé ni mot de passe en clair, refuse un mauvais mot de passe', async () => {
    const w = wallet(), pw = 'phrase secrète du wallet 42';
    const v = await sealVault({ privateKey: w.privateKey }, w.address, pw);
    expect(v).toMatchObject({ v: 2, kdf: { alg: 'argon2id', m: 19456, t: 2, p: 1 } });
    const json = JSON.stringify(v);
    expect(json).not.toContain(w.privateKey);
    expect(json).not.toContain(pw);
    expect((await openVault(v, pw)).privateKey).toBe(w.privateKey);
    await expect(openVault(v, pw + '!')).rejects.toThrow('Mot de passe incorrect');
    // coffre recollé sur une autre adresse : l'authentification AES-GCM échoue
    await expect(openVault({ ...v, address: wallet().address }, pw)).rejects.toThrow();
    // paramètres Argon2id affaiblis par un attaquant : refusés
    await expect(openVault({ ...v, kdf: { ...v.kdf, m: 8 } }, pw)).rejects.toThrow('Coffre invalide');
    expect((await sealVault({ privateKey: w.privateKey }, w.address, pw)).salt).not.toBe(v.salt);
  });

  it('ouvre encore les anciens coffres PBKDF2 (v1) pour les migrer', async () => {
    const w = wallet(), pw = 'ancien mot de passe', enc = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const base = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 210_000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify({ privateKey: w.privateKey })));
    const b64 = (b: ArrayBuffer | Uint8Array) => Buffer.from(new Uint8Array(b)).toString('base64');
    const v1: VaultV1 = { v: 1, address: w.address, salt: b64(salt), iv: b64(iv), data: b64(data) };
    expect((await openVault(v1, pw)).privateKey).toBe(w.privateKey);
  });
});

describe('administration : sessions, 2FA, CSRF, brute force', () => {
  afterEach(() => vi.useRealTimers());

  async function setup(extra = {}) {
    const passwordHash = await hashPassword(ADMIN_PW, FAST), totpSecret = newTotpSecret();
    const node = newNode();
    const { app } = createApp(node, { admin: { passwordHash, totpSecret, secureCookie: true }, ...extra });
    const code = (offset = 0) => hotp(base32Decode(totpSecret), Math.floor(Date.now() / 30_000) + offset);
    return { app, node, code, passwordHash, totpSecret };
  }
  const cookieOf = (res: request.Response) => String(res.headers['set-cookie']?.[0] ?? '').split(';')[0];

  it('sans session : toute action admin refusée côté serveur (le bouton caché ne suffit pas)', async () => {
    const { app, node } = await setup();
    await request(app).post('/api/mining/start').send({ address: wallet().address }).expect(401);
    await request(app).post('/api/mining/stop').expect(401);
    await request(app).post('/api/network/peers').send({ url: 'ws://x/p2p' }).expect(401);
    await request(app).post('/api/admin/logout-all').expect(401);
    await request(app).post('/api/mining/stop').set('Cookie', 'nova_admin=' + 'A'.repeat(43)).expect(401); // cookie forgé
    expect((await request(app).get('/api/admin/session')).body).toEqual({ configured: true, admin: false });
    node.close();
  });

  it('connexion : mot de passe ET code 2FA requis, message identique, cookie HttpOnly/Secure/SameSite=Strict', async () => {
    const { app, node, code, passwordHash, totpSecret } = await setup();
    const bad1 = await request(app).post('/api/admin/login').send({ password: 'mauvais mot de passe', code: code() }).expect(401);
    const bad2 = await request(app).post('/api/admin/login').send({ password: ADMIN_PW, code: '000000' }).expect(401);
    expect(bad1.body).toEqual(bad2.body); // ne révèle pas quel facteur est faux
    const ok = await request(app).post('/api/admin/login').send({ password: ADMIN_PW, code: code() }).expect(200);
    const set = String(ok.headers['set-cookie'][0]);
    expect(set).toMatch(/HttpOnly/); expect(set).toMatch(/Secure/); expect(set).toMatch(/SameSite=Strict/); expect(set).toMatch(/Path=\/api/);
    // aucune réponse ne contient le mot de passe, son hash ou le secret 2FA
    for (const r of [ok, bad1, await request(app).get('/api/info'), await request(app).get('/api/admin/session').set('Cookie', cookieOf(ok))]) {
      const body = JSON.stringify(r.body) + JSON.stringify(r.headers);
      for (const secret of [ADMIN_PW, passwordHash, totpSecret]) expect(body).not.toContain(secret);
    }
    await request(app).post('/api/mining/stop').set('Cookie', cookieOf(ok)).expect(200);
    // rejeu du même code 2FA refusé
    await request(app).post('/api/admin/login').send({ password: ADMIN_PW, code: code() }).expect(401);
    node.close();
  });

  it('anti-fixation, déconnexion, déconnexion de tous les appareils', async () => {
    const { app, node, code } = await setup();
    const forged = 'nova_admin=' + 'B'.repeat(43);
    const a = await request(app).post('/api/admin/login').set('Cookie', forged).send({ password: ADMIN_PW, code: code(-1) }).expect(200);
    expect(cookieOf(a)).not.toBe(forged); // l'identifiant de session est toujours régénéré par le serveur
    const b = await request(app).post('/api/admin/login').send({ password: ADMIN_PW, code: code(0) }).expect(200);
    await request(app).post('/api/admin/logout').set('Cookie', cookieOf(a)).expect(200);
    await request(app).post('/api/mining/stop').set('Cookie', cookieOf(a)).expect(401); // session détruite côté serveur
    await request(app).post('/api/mining/stop').set('Cookie', cookieOf(b)).expect(200);
    const c = await request(app).post('/api/admin/login').send({ password: ADMIN_PW, code: code(1) }).expect(200);
    await request(app).post('/api/admin/logout-all').set('Cookie', cookieOf(c)).expect(200);
    await request(app).post('/api/mining/stop').set('Cookie', cookieOf(b)).expect(401);
    node.close();
  });

  it('expiration après 30 min d’inactivité', async () => {
    const { app, node, code } = await setup();
    const ok = await request(app).post('/api/admin/login').send({ password: ADMIN_PW, code: code() }).expect(200);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 31 * 60_000);
    await request(app).post('/api/mining/stop').set('Cookie', cookieOf(ok)).expect(401);
    node.close();
  });

  it('CSRF : une requête venant d’un autre site est refusée même avec une session valide', async () => {
    const { app, node, code } = await setup({ corsOrigin: 'https://nova.example' });
    const ok = await request(app).post('/api/admin/login').set('Origin', 'https://nova.example').send({ password: ADMIN_PW, code: code() }).expect(200);
    await request(app).post('/api/mining/stop').set('Cookie', cookieOf(ok)).set('Origin', 'https://evil.example').expect(403);
    await request(app).post('/api/admin/login').set('Origin', 'https://evil.example').send({ password: 'x', code: '1' }).expect(403);
    await request(app).post('/api/mining/stop').set('Cookie', cookieOf(ok)).set('Origin', 'https://nova.example').expect(200);
    node.close();
  });

  it('brute force : 5 échecs par IP puis blocage 15 min ; derrière le proxy chaque IP réelle est comptée séparément', async () => {
    const { app, node } = await setup({ trustProxy: true });
    const attempt = (ip: string) => request(app).post('/api/admin/login').set('X-Forwarded-For', ip).send({ password: 'mauvais mot de passe', code: '123456' });
    for (let i = 0; i < 5; i++) expect((await attempt('203.0.113.7')).status).toBe(401);
    expect((await attempt('203.0.113.7')).status).toBe(429);
    expect((await attempt('198.51.100.9')).status).toBe(401); // un autre utilisateur n'est pas bloqué
    node.close();
  });

  it('sans proxy de confiance, X-Forwarded-For est ignoré (impossible de contourner la limite en changeant d’en-tête)', async () => {
    const { app, node } = await setup();
    for (let i = 0; i < 5; i++) await request(app).post('/api/admin/login').set('X-Forwarded-For', `10.0.0.${i}`).send({ password: 'mauvais', code: '123456' });
    expect((await request(app).post('/api/admin/login').set('X-Forwarded-For', '10.9.9.9').send({ password: 'mauvais', code: '123456' })).status).toBe(429);
    node.close();
  });

  it('rejette la configuration d’un mot de passe en clair ou sans 2FA', () => {
    expect(() => createApp(newNode(), { admin: { passwordHash: 'MonMotDePasse', totpSecret: newTotpSecret() } })).toThrow(/Argon2id/);
    expect(() => createApp(newNode(), { admin: { passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHRzYWx0c2E$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g' } })).toThrow(/2FA|TOTP/);
  });
});

describe('API : en-têtes, limites, fuites', () => {
  it('en-têtes de sécurité sur toutes les réponses API', async () => {
    const node = newNode(), { app } = createApp(node);
    const r = await request(app).get('/api/info');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['x-powered-by']).toBeUndefined();
    const e = await request(app).get('/api/blocks/../../etc/passwd');
    expect(JSON.stringify(e.body)).not.toMatch(/root:|stack|at \//); // pas de fuite technique
    node.close();
  });

  it('limite de soumission de transactions par IP', async () => {
    const node = newNode(), { app } = createApp(node, { txPerMin: 3 });
    for (let i = 0; i < 3; i++) await request(app).post('/api/transactions').send({}).expect(400);
    await request(app).post('/api/transactions').send({}).expect(429);
    node.close();
  });

  it('injection SQL : les paramètres sont traités comme des données', async () => {
    const node = newNode(), { app } = createApp(node);
    for (const q of ["' OR 1=1 --", "1; DROP TABLE blocks", '%27%20OR%201%3D1']) {
      const r = await request(app).get(`/api/transactions/${encodeURIComponent(q)}`);
      expect(r.status).toBe(404);
      expect((await request(app).get(`/api/search/${encodeURIComponent(q)}`)).status).toBe(404);
    }
    expect((await request(app).get('/api/blocks?limit=1')).body.total).toBe(1); // table intacte
    node.close();
  });

  it('.env : seuls le hash et le secret 2FA sont écrits, l’ancien jeton en clair est supprimé', () => {
    const out = upsertEnv("PORT=4000\nADMIN_TOKEN=secret-en-clair\nADMIN_PASSWORD_HASH='old'\n", { ADMIN_PASSWORD_HASH: '$argon2id$x', ADMIN_TOTP_SECRET: 'ABC' });
    expect(out).toBe("PORT=4000\nADMIN_PASSWORD_HASH='$argon2id$x'\nADMIN_TOTP_SECRET='ABC'\n");
  });

  it('dépôt : aucun secret, mot de passe ou jeton dans le code ; rien de sensible dans localStorage', () => {
    const root = join(__dirname, '..');
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        if (['node_modules', '.next', 'data', '.git'].includes(f) || f.endsWith('.zip')) continue;
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx|mjs|js|json|sh|md|example|yml)$|Caddyfile|Dockerfile/.test(f)) files.push(p);
      }
    };
    walk(root);
    expect(files.some((f) => f.endsWith('/.env'))).toBe(false);
    expect(readFileSync(join(root, '.gitignore'), 'utf8')).toMatch(/^\.env$/m);
    for (const f of files) {
      const s = readFileSync(f, 'utf8');
      expect(s, f).not.toMatch(/ADMIN_PASSWORD_HASH='\$argon2id\$v=19\$m=\d+,t=\d,p=\d\$[A-Za-z0-9+/]{20}/);
      expect(s, f).not.toMatch(/ADMIN_TOTP_SECRET='[A-Z2-7]{16,}'/);
      expect(s, f).not.toMatch(/-----BEGIN [A-Z ]*PRIVATE KEY-----/);
      if (f.includes('/frontend/')) {
        expect(s, f).not.toMatch(/localStorage\.setItem\([^)]*(password|token|admin|privateKey)/i);
        expect(s, f).not.toMatch(/sessionStorage/);
      }
      // admin-setup.ts est l'outil en ligne de commande qui AFFICHE le hash au propriétaire (à coller chez l'hébergeur) :
      // il ne doit jamais afficher le mot de passe saisi (variable pw)
      if (f.endsWith('/backend/src/admin-setup.ts')) expect(s, f).not.toMatch(/console\.log\([^)]*\bpw\b/);
      else if (f.includes('/backend/src/')) expect(s, f).not.toMatch(/console\.(log|warn|error)\([^)]*(password|totpSecret|passwordHash|cookie)/i);
    }
  });
});
