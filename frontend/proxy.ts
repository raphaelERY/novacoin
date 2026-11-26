import { NextResponse, type NextRequest } from 'next/server';

/**
 * En-têtes de sécurité de chaque page, dont une CSP stricte à nonce (nouveau nonce à chaque requête) :
 * seuls les scripts de l'application s'exécutent, le site ne peut pas être encadré (anti-clickjacking)
 * et le navigateur ne peut contacter que le nœud NovaCoin (+ le service de vérification des mots de passe fuités).
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const dev = process.env.NODE_ENV === 'development';
  const https = request.headers.get('x-forwarded-proto') === 'https' || request.nextUrl.protocol === 'https:';

  // API du nœud : URL de build (production, même domaine via Caddy) ou port 4000 du même hôte (local)
  const host = request.nextUrl.hostname;
  const apis = new Set<string>(["'self'", 'https://api.pwnedpasswords.com']);
  const reqHost = request.headers.get('host');
  if (reqHost && /^[a-z0-9.-]+(:\d{1,5})?$/i.test(reqHost)) { apis.add(`wss://${reqHost}`); apis.add(`ws://${reqHost}`); } // WebSocket du même site (tunnel, proxy)
  for (const base of [process.env.NEXT_PUBLIC_API_URL, `http://${host}:4000`]) {
    if (!base) continue;
    try { const u = new URL(base); apis.add(u.origin); apis.add(`${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}`); } catch { /* ignorée */ }
  }

  // PayPal (boutique NFT uniquement, si configuré) : script, fenêtres de paiement et appels réseau PayPal
  const paypal = !!process.env.PAYPAL_CLIENT_ID && request.nextUrl.pathname.startsWith('/nft');
  if (paypal) { apis.add('https://*.paypal.com'); }
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    // attributs style="" générés par les animations : pas d'exécution de code possible via CSS
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data:${paypal ? ' https://*.paypal.com https://*.paypalobjects.com' : ''}`,
    `frame-src ${paypal ? 'https://*.paypal.com' : "'none'"}`,
    "font-src 'self'",
    `connect-src ${[...apis].join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    ...(https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set('Content-Security-Policy', csp);
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
  res.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  if (https) res.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  return res;
}

export const config = {
  matcher: [
    {
      source: '/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|manifest.webmanifest).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
