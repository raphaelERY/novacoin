import { createHash, randomBytes } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { isPhc, verifyPassword } from './hash';
import { verifyTotp } from './totp';
import { audit } from './audit';

export interface AdminConfig {
  /** Hash Argon2id (format PHC) du mot de passe admin. Jamais le mot de passe lui-même. */
  passwordHash?: string;
  /** Secret TOTP base32 (2FA obligatoire dès qu'un mot de passe admin est configuré). */
  totpSecret?: string;
  /** Origines autorisées pour les requêtes qui modifient l'état (anti-CSRF). */
  allowedOrigins?: string[];
  /** false uniquement pour du http://localhost en développement. */
  secureCookie?: boolean;
  /** true en ligne : sans mot de passe admin configuré, les actions admin sont refusées au lieu d'être ouvertes. */
  required?: boolean;
}

const COOKIE = 'nova_admin';
const ABSOLUTE_MS = 12 * 3600_000; // durée maximale d'une session
const IDLE_MS = 30 * 60_000; // déconnexion après 30 min d'inactivité

interface Session { created: number; seen: number }

/**
 * Administration du nœud (minage, pairs). Sans configuration, les actions admin sont ouvertes
 * (usage local) ; dès que passwordHash est défini, mot de passe Argon2id + code TOTP sont exigés.
 */
export function createAdmin(cfg: AdminConfig) {
  if (cfg.passwordHash && !isPhc(cfg.passwordHash)) throw new Error(`ADMIN_PASSWORD_HASH invalide (hash Argon2id attendu) : la valeur doit commencer par $argon2id$v=19$ (${cfg.passwordHash.length} caractères reçus ; vérifiez qu'il n'y a ni « ADMIN_PASSWORD_HASH = » devant, ni coupure de ligne). Recréez-la avec npm run admin:render.`);
  if (cfg.passwordHash && !cfg.totpSecret) throw new Error('ADMIN_TOTP_SECRET manquant : la 2FA est obligatoire pour l’admin (npm run admin:setup)');
  const enabled = !!cfg.passwordHash;
  // on ne garde que le SHA-256 des identifiants : une fuite mémoire/log ne donne pas de session utilisable
  const sessions = new Map<string, Session>();
  let lastTotpStep = -1;
  let loginBusy = false;
  let globalFails: number[] = [];
  const sid = (raw: string) => createHash('sha256').update(raw).digest('hex');

  const readCookie = (req: Request) => {
    const m = (req.headers.cookie ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(COOKIE + '='));
    return m ? m.slice(COOKIE.length + 1) : '';
  };
  const cookieOpts = { httpOnly: true, secure: cfg.secureCookie !== false, sameSite: 'strict' as const, path: '/api' };

  function current(req: Request): string | null {
    const raw = readCookie(req);
    if (!/^[A-Za-z0-9_-]{43}$/.test(raw)) return null;
    const id = sid(raw), s = sessions.get(id), now = Date.now();
    if (!s) return null;
    if (now - s.created > ABSOLUTE_MS || now - s.seen > IDLE_MS) { sessions.delete(id); return null; }
    s.seen = now;
    return id;
  }

  /** Anti-CSRF : une requête qui modifie l'état doit venir de notre propre site (Origin) ; le cookie est en plus SameSite=Strict. */
  function sameOrigin(req: Request): boolean {
    const origin = req.get('origin');
    if (!origin) return true; // pas de navigateur (curl, nœud) : pas de vecteur CSRF, l'auth reste exigée
    try {
      const o = new URL(origin);
      return (cfg.allowedOrigins ?? []).includes(o.origin) || o.host === req.get('host');
    } catch { return false; }
  }

  const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
    if (!sameOrigin(req)) { audit('csrf_blocked', { ip: req.ip, detail: req.path }); return void res.status(403).json({ error: 'Origine refusée' }); }
    if (!enabled && cfg.required) return void res.status(403).json({ error: 'Administration désactivée : configurez ADMIN_PASSWORD_HASH et ADMIN_TOTP_SECRET' });
    if (!enabled) return next();
    if (!current(req)) { audit('admin_denied', { ip: req.ip, detail: req.path }); return void res.status(401).json({ error: 'Connexion administrateur requise (Paramètres → Administration)' }); }
    next();
  };

  const router = express.Router();
  const loginLimiter = rateLimit({
    windowMs: 15 * 60_000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false, skipSuccessfulRequests: true,
    validate: { xForwardedForHeader: false },
    handler: (req, res) => { audit('admin_login_ratelimited', { ip: req.ip }); res.status(429).json({ error: 'Trop de tentatives. Réessayez dans 15 minutes.' }); },
  });

  router.get('/session', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ configured: enabled, admin: enabled ? !!current(req) : !cfg.required });
  });

  router.post('/login', loginLimiter, async (req, res) => {
    if (!enabled) return void res.status(400).json({ error: 'Aucun administrateur configuré sur ce nœud' });
    if (!sameOrigin(req)) return void res.status(403).json({ error: 'Origine refusée' });
    const { password, code } = req.body ?? {};
    if (typeof password !== 'string' || typeof code !== 'string' || password.length > 1024) return void res.status(400).json({ error: 'Requête invalide' });
    // anti credential-stuffing distribué : au-delà de 20 échecs en 15 min, toute connexion admin est suspendue
    const now = Date.now();
    globalFails = globalFails.filter((t) => now - t < 15 * 60_000);
    if (globalFails.length >= 20) { audit('admin_login_locked', { ip: req.ip }); return void res.status(429).json({ error: 'Connexions admin temporairement suspendues. Réessayez plus tard.' }); }
    if (loginBusy) return void res.status(429).json({ error: 'Connexion en cours, réessayez' }); // un seul calcul Argon2id à la fois (anti-DoS CPU)
    loginBusy = true;
    try {
      const pwOk = await verifyPassword(password, cfg.passwordHash!);
      const step = pwOk ? verifyTotp(cfg.totpSecret!, code.trim(), lastTotpStep) : null;
      if (!pwOk || step === null) {
        globalFails.push(now);
        audit('admin_login_fail', { ip: req.ip, detail: pwOk ? 'code 2FA' : 'mot de passe' });
        return void res.status(401).json({ error: 'Identifiants incorrects' }); // message identique : ne révèle pas quel facteur a échoué
      }
      lastTotpStep = step;
      // nouvelle session à chaque connexion (anti-fixation) ; l'ancienne éventuelle est détruite
      const old = readCookie(req);
      if (old) sessions.delete(sid(old));
      const raw = randomBytes(32).toString('base64url');
      sessions.set(sid(raw), { created: now, seen: now });
      audit('admin_login_ok', { ip: req.ip });
      res.cookie(COOKIE, raw, { ...cookieOpts, maxAge: ABSOLUTE_MS }).json({ admin: true });
    } finally { loginBusy = false; }
  });

  router.post('/logout', (req, res) => {
    const raw = readCookie(req);
    if (raw) sessions.delete(sid(raw));
    audit('admin_logout', { ip: req.ip });
    res.clearCookie(COOKIE, cookieOpts).json({ admin: false });
  });

  router.post('/logout-all', requireAdmin, (req, res) => {
    const n = sessions.size;
    sessions.clear();
    audit('admin_logout_all', { ip: req.ip, count: n });
    res.clearCookie(COOKIE, cookieOpts).json({ admin: false, closed: n });
  });

  return { router, requireAdmin, enabled, sessionCount: () => sessions.size };
}
