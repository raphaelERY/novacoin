import express, { type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { randomBytes } from 'node:crypto';
import { isValidAddress, keyPairFromPrivateKey, nftId, sha256Hex, signTransaction, type Block } from '@nova/shared';
import type { NovaNode } from '../node';
import { ValidationError } from '../core/validation';
import { audit } from '../security/audit';

/**
 * Boutique NFT. Chaque NFT est créé (mint) au moment de l'achat, directement sur l'adresse de l'acheteur,
 * signé par la clé de la boutique (qui ne détient que des NFT et un peu de NVC pour les frais).
 * Paiement en NVC : virement vers `payTo` avec le libellé de la commande, détecté dans les blocs.
 * Paiement PayPal : capture vérifiée côté serveur auprès de PayPal (montant, devise, commande).
 */
export interface ShopConfig {
  /** clé privée hex de la boutique ; sans elle la boutique est fermée */
  shopKey?: string;
  /** adresse qui reçoit les paiements en NVC (par défaut : l'adresse de la boutique) */
  payTo?: string;
  paypal?: { clientId: string; secret: string; live: boolean };
  fetch?: typeof fetch;
}

export interface Item {
  id: string; collection: string; name: string; description: string; image: string;
  priceEurCents: number; priceNvc: string; supply: number; active: boolean; createdAt: number;
}
export interface Order {
  id: string; itemId: string; buyer: string; method: 'nvc' | 'paypal';
  status: 'pending' | 'paid' | 'sent' | 'delivered' | 'refund';
  priceNvc: string; priceEurCents: number; createdAt: number;
  edition?: number; nftId?: string; txHash?: string; paypalOrderId?: string; paymentRef?: string; error?: string;
}

const ORDER_TTL = 30 * 60_000; // une commande NVC non payée libère sa place après 30 min
const MAX_IMAGE = 512 * 1024;
const TEXT = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);

/** Type réel d'une image d'après ses premiers octets (jamais d'après l'extension ou l'en-tête du client). */
export function imageType(b: Buffer): string | null {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (b.length > 6 && /^GIF8[79]a$/.test(b.toString('ascii', 0, 6))) return 'image/gif';
  return null;
}

export function createShop(node: NovaNode, cfg: ShopConfig, requireAdmin: RequestHandler) {
  const kv = node.store;
  const shop = cfg.shopKey ? keyPairFromPrivateKey(cfg.shopKey) : null;
  const payTo = cfg.payTo ?? shop?.address ?? '';
  const http = cfg.fetch ?? fetch;
  const read = <T,>(k: string): T | undefined => { const v = kv.kvGet(k); return v ? JSON.parse(v) : undefined; };
  const items = () => kv.kvList('item:').map((r) => JSON.parse(r.value) as Item);
  const orders = () => kv.kvList('order:').map((r) => JSON.parse(r.value) as Order);
  const saveOrder = (o: Order) => kv.kvSet(`order:${o.id}`, JSON.stringify(o));

  /** Exemplaires vendus ou réservés (commandes NVC récentes non payées). */
  function taken(itemId: string, now = Date.now()) {
    return orders().filter((o) => o.itemId === itemId && (o.status !== 'pending' ? o.status !== 'refund' : now - o.createdAt < ORDER_TTL)).length;
  }
  const publicItem = (i: Item) => ({ ...i, remaining: Math.max(0, i.supply - taken(i.id)) });

  function markPaid(o: Order, ref: string) {
    const item = read<Item>(`item:${o.itemId}`)!;
    const used = orders().filter((x) => x.itemId === o.itemId && x.edition).map((x) => x.edition!);
    const edition = Array.from({ length: item.supply }, (_, i) => i + 1).find((e) => !used.includes(e));
    o.paymentRef = ref;
    if (!edition) { o.status = 'refund'; o.error = 'Payé mais stock épuisé : remboursement à effectuer'; audit('shop_refund_needed', { detail: o.id }); }
    else { o.status = 'paid'; o.edition = edition; o.nftId = nftId(shop!.address, item.collection, edition); }
    saveOrder(o);
    audit('shop_paid', { detail: `${o.id} ${o.method}` });
    if (o.status === 'paid') deliver(o);
  }

  /** Crée le NFT sur l'adresse de l'acheteur. En cas d'échec (frais manquants…), nouvel essai au prochain bloc. */
  function deliver(o: Order) {
    const item = read<Item>(`item:${o.itemId}`)!;
    try {
      const tx = signTransaction({
        from: shop!.address, to: o.buyer, amount: '0', fee: String(node.cfg.minFee),
        nonce: node.mempool.nextNonce(shop!.address, node.chain.state), timestamp: Date.now(), memo: `Commande ${o.id}`,
        nft: { op: 'mint', id: o.nftId!, collection: item.collection, name: `${item.name} #${o.edition}`, image: item.image, edition: o.edition!, supply: item.supply },
      }, shop!.privateKey);
      node.submitTx(tx);
      Object.assign(o, { status: 'sent', txHash: tx.hash, error: undefined });
    } catch (e) {
      o.error = (e as Error).message;
    }
    saveOrder(o);
  }

  // À chaque bloc : paiements NVC reçus, livraisons confirmées, nouvelles tentatives
  function onBlock(block: Block) {
    for (const t of block.transactions) {
      const m = /^NFT-([a-f0-9]{16})$/.exec(t.memo ?? '');
      if (m && t.to === payTo && !t.nft) {
        const o = read<Order>(`order:${m[1]}`);
        if (o && o.method === 'nvc' && o.status === 'pending' && t.from === o.buyer && BigInt(t.amount) >= BigInt(o.priceNvc)) markPaid(o, t.hash);
      }
    }
    const confirmed = new Set(block.transactions.map((t) => t.hash));
    for (const o of orders()) {
      if (o.status === 'sent' && o.txHash && confirmed.has(o.txHash)) { o.status = 'delivered'; saveOrder(o); }
      else if (o.status === 'paid') deliver(o);
      else if (o.status === 'sent' && o.txHash && !node.mempool.txs.has(o.txHash) && !kv.getTx(o.txHash)) {
        // tx perdue (réorganisation, redémarrage) : le NFT existe-t-il déjà ? sinon on renvoie
        if (node.chain.state.nfts.get(o.nftId!)?.owner === o.buyer) { o.status = 'delivered'; saveOrder(o); } else deliver(o);
      }
    }
  }
  if (shop) {
    // différé : laisse le nœud mettre à jour la mempool avant de signer une nouvelle livraison
    node.chain.on('block', (b: Block) => setImmediate(() => onBlock(b)));
    node.chain.on('reorg', ({ fork }: { fork: number }) => setImmediate(() => node.chain.chain.slice(fork).forEach(onBlock)));
  }

  // --- PayPal (API Orders v2) ---
  const pp = cfg.paypal;
  const ppBase = pp?.live ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
  async function ppToken(): Promise<string> {
    const r = await http(`${ppBase}/v1/oauth2/token`, {
      method: 'POST', body: 'grant_type=client_credentials',
      headers: { Authorization: 'Basic ' + Buffer.from(`${pp!.clientId}:${pp!.secret}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    if (!r.ok) throw new Error('PayPal indisponible');
    return (await r.json() as { access_token: string }).access_token;
  }
  async function pp_(path: string, method: string, body?: unknown) {
    const r = await http(`${ppBase}${path}`, { method, headers: { Authorization: `Bearer ${await ppToken()}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) as Record<string, any> };
  }
  /** Le paiement est accepté seulement si PayPal confirme : capturé, en euros, au bon montant, pour cette commande. */
  function ppVerified(data: Record<string, any>, o: Order): string | null {
    const pu = data?.purchase_units?.[0];
    const cap = pu?.payments?.captures?.[0];
    const value = (o.priceEurCents / 100).toFixed(2);
    const ok = data?.status === 'COMPLETED' && cap?.status === 'COMPLETED' && cap?.amount?.currency_code === 'EUR'
      && cap?.amount?.value === value && (cap?.custom_id ?? pu?.custom_id) === o.id;
    return ok ? String(cap.id) : null;
  }

  const r = express.Router();
  const orderLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, validate: false });

  r.get('/', (_req, res) => {
    res.json({
      enabled: !!shop, shopAddress: shop?.address ?? null, payTo: payTo || null,
      shopBalance: shop ? node.chain.state.balance(shop.address).toString() : '0',
      paypal: pp ? { clientId: pp.clientId, live: pp.live } : null,
      items: items().filter((i) => i.active).sort((a, b) => b.createdAt - a.createdAt).map(publicItem),
    });
  });

  r.get('/items/:id', (req, res) => {
    const i = read<Item>(`item:${String(req.params.id).replace(/[^a-f0-9]/g, '')}`);
    if (!i || !i.active) return void res.status(404).json({ error: 'Article introuvable' });
    res.json(publicItem(i));
  });

  r.get('/images/:hash', (req, res) => {
    const h = req.params.hash;
    const data = /^[a-f0-9]{64}$/.test(h) ? kv.kvGet(`img:${h}`) : undefined;
    if (!data) return void res.status(404).json({ error: 'Image introuvable' });
    const buf = Buffer.from(data, 'base64');
    res.set({ 'Content-Type': imageType(buf) ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
    res.send(buf);
  });

  r.post('/orders', orderLimiter, async (req, res) => {
    if (!shop) throw new ValidationError('La boutique est fermée');
    const { itemId, buyer, method } = req.body ?? {};
    const item = typeof itemId === 'string' ? read<Item>(`item:${itemId.replace(/[^a-f0-9]/g, '')}`) : undefined;
    if (!item || !item.active) throw new ValidationError('Article introuvable');
    if (!isValidAddress(buyer)) throw new ValidationError('Adresse de l’acheteur invalide');
    if (method !== 'nvc' && method !== 'paypal') throw new ValidationError('Moyen de paiement invalide');
    if (method === 'paypal' && !pp) throw new ValidationError('Le paiement PayPal n’est pas activé');
    if (method === 'nvc' && buyer === payTo) throw new ValidationError('Le compte vendeur ne peut pas s’acheter un NFT en NVC');
    if (taken(item.id) >= item.supply) throw new ValidationError('Épuisé');
    const o: Order = { id: randomBytes(8).toString('hex'), itemId: item.id, buyer, method, status: 'pending', priceNvc: item.priceNvc, priceEurCents: item.priceEurCents, createdAt: Date.now() };
    if (method === 'paypal') {
      const c = await pp_('/v2/checkout/orders', 'POST', {
        intent: 'CAPTURE',
        purchase_units: [{ reference_id: o.id, custom_id: o.id, description: item.name.slice(0, 120), amount: { currency_code: 'EUR', value: (item.priceEurCents / 100).toFixed(2) } }],
      });
      if (!c.ok || !c.data.id) throw new ValidationError('Impossible de créer le paiement PayPal');
      o.paypalOrderId = String(c.data.id);
    }
    saveOrder(o);
    audit('shop_order', { ip: req.ip, detail: `${o.id} ${method}` });
    res.status(201).json({ orderId: o.id, paypalOrderId: o.paypalOrderId ?? null, payTo, amount: o.priceNvc, memo: `NFT-${o.id}`, expiresAt: o.createdAt + ORDER_TTL });
  });

  r.post('/orders/:id/capture', orderLimiter, async (req, res) => {
    const o = read<Order>(`order:${String(req.params.id).replace(/[^a-f0-9]/g, '')}`);
    if (!o || o.method !== 'paypal' || !o.paypalOrderId) return void res.status(404).json({ error: 'Commande introuvable' });
    if (o.status === 'pending') {
      let c = await pp_(`/v2/checkout/orders/${encodeURIComponent(o.paypalOrderId)}/capture`, 'POST', {});
      if (!c.ok) c = await pp_(`/v2/checkout/orders/${encodeURIComponent(o.paypalOrderId)}`, 'GET'); // déjà capturée ?
      const ref = ppVerified(c.data, o);
      if (!ref) { audit('shop_paypal_rejected', { ip: req.ip, detail: o.id }); throw new ValidationError('Paiement PayPal non confirmé'); }
      markPaid(o, ref);
    }
    res.json({ status: read<Order>(`order:${o.id}`)!.status });
  });

  r.get('/orders/:id', (req, res) => {
    const o = read<Order>(`order:${String(req.params.id).replace(/[^a-f0-9]/g, '')}`);
    if (!o) return void res.status(404).json({ error: 'Commande introuvable' });
    const { paypalOrderId: _p, paymentRef: _r, ...pub } = o;
    res.json(pub);
  });

  // --- Administration (session admin + 2FA exigées) ---
  r.post('/images', requireAdmin, (req, res) => {
    const buf = typeof req.body?.data === 'string' ? Buffer.from(req.body.data, 'base64') : Buffer.alloc(0);
    if (!buf.length || buf.length > MAX_IMAGE) throw new ValidationError('Image vide ou trop lourde (512 Ko maximum)');
    if (!imageType(buf)) throw new ValidationError('Format refusé : PNG, JPEG, WEBP ou GIF uniquement');
    const hash = sha256Hex(buf.toString('base64'));
    kv.kvSet(`img:${hash}`, buf.toString('base64'));
    audit('shop_image', { ip: req.ip, detail: hash });
    res.status(201).json({ hash });
  });

  r.post('/items', requireAdmin, (req, res) => {
    const b = req.body ?? {};
    if (!shop) throw new ValidationError('Configurez SHOP_PRIVATE_KEY pour ouvrir la boutique');
    if (!TEXT(b.name, 60) || !TEXT(b.collection, 60)) throw new ValidationError('Nom et collection requis (60 caractères max.)');
    if (b.description !== undefined && typeof b.description !== 'string') throw new ValidationError('Description invalide');
    if (typeof b.image !== 'string' || !kv.kvGet(`img:${b.image}`)) throw new ValidationError('Image introuvable : envoyez-la d’abord');
    if (!Number.isInteger(b.priceEurCents) || b.priceEurCents < 0 || b.priceEurCents > 1_000_000) throw new ValidationError('Prix en euros invalide');
    if (typeof b.priceNvc !== 'string' || !/^[1-9]\d{0,20}$/.test(b.priceNvc)) throw new ValidationError('Prix en NVC invalide');
    if (!Number.isInteger(b.supply) || b.supply < 1 || b.supply > 10_000) throw new ValidationError('Nombre d’exemplaires : 1 à 10 000');
    const existing = items().find((i) => i.collection === b.collection.trim());
    if (existing) throw new ValidationError('Cette collection existe déjà : choisissez un autre nom de collection');
    const item: Item = {
      id: randomBytes(8).toString('hex'), collection: b.collection.trim(), name: b.name.trim(), description: String(b.description ?? '').slice(0, 1000),
      image: b.image, priceEurCents: b.priceEurCents, priceNvc: b.priceNvc, supply: b.supply, active: true, createdAt: Date.now(),
    };
    kv.kvSet(`item:${item.id}`, JSON.stringify(item));
    audit('shop_item_created', { ip: req.ip, detail: `${item.id} ${item.collection}` });
    res.status(201).json(item);
  });

  r.post('/items/:id/active', requireAdmin, (req, res) => {
    const i = read<Item>(`item:${String(req.params.id).replace(/[^a-f0-9]/g, '')}`);
    if (!i) return void res.status(404).json({ error: 'Article introuvable' });
    i.active = req.body?.active === true;
    kv.kvSet(`item:${i.id}`, JSON.stringify(i));
    res.json(i);
  });

  r.get('/admin/orders', requireAdmin, (_req, res) => {
    res.json({ orders: orders().sort((a, b) => b.createdAt - a.createdAt).slice(0, 200), items: items().map(publicItem) });
  });

  return r;
}
