# API REST

Base : `http://localhost:4000/api`. Réponses JSON ; erreurs `{ "error": "message" }` avec code 4xx/5xx.
Montants : chaînes d'entiers en unités (1 NVC = 100 000 000). Rate limit : 600 requêtes/min/IP (configurable).

## Chaîne & statistiques

| Méthode | Route | Description |
|---|---|---|
| GET | `/info` | Config, hauteur, pointe, difficulté, prochaine difficulté, récompense, prochain halving, masse émise |
| GET | `/stats?blocks=50` | Temps moyen de bloc, hashrate estimé, comptes, séries pour graphiques |
| GET | `/chain/validate` | Revalide toute la chaîne depuis le genesis |
| GET | `/search/:q` | Résout hauteur / hash de bloc / hash de tx / adresse → `{type, id}` |

## Blocs

| GET | `/blocks?limit=20&offset=0` | Derniers blocs (résumés), du plus récent au plus ancien |
|---|---|---|
| GET | `/blocks/:hauteurOuHash` | Bloc complet + confirmations |

## Transactions

| Méthode | Route | Description |
|---|---|---|
| GET | `/transactions?limit=20&coinbase=false` | Dernières transactions confirmées |
| GET | `/transactions/:hash` | Tx confirmée ou en attente |
| POST | `/transactions` | Soumet une tx **déjà signée** (voir ci-dessous). 201 si acceptée en mempool |
| GET | `/mempool` | Transactions en attente |

Corps de `POST /transactions` (signé côté client avec `signTransaction` de `@nova/shared`) :

```json
{ "hash": "…", "from": "nvc…", "to": "nvc…", "amount": "1250000000", "fee": "1000",
  "nonce": 0, "timestamp": 1767225600000, "publicKey": "…64 hex", "signature": "…128 hex",
  "memo": "Libellé facultatif (1-140 caractères, signé, public)" }
```

`memo` est facultatif ; s'il est présent il est inclus dans le hash signé (`…|publicKey|memo`).

Le `nonce` doit être `nextNonce` renvoyé par `/address/:address`.

## Adresses / wallets

| GET | `/address/:address?limit=50&offset=0` | Solde, solde disponible, entrées/sorties en attente, nonce, `nextNonce`, historique |
|---|---|---|

Les wallets sont créés et les transactions signées **dans le client** : aucune route ne reçoit de clé privée.

## Minage

| Méthode | Route | Description |
|---|---|---|
| GET | `/mining` | État : hashrate, threads, job en cours, blocs minés, difficulté, récompense |
| POST | `/mining/start` | `{ "address": "nvc…", "threads": 3 }` |
| POST | `/mining/stop` | Arrête les workers |

## Réseau

| Méthode | Route | Description |
|---|---|---|
| GET | `/network/peers` | Pairs connectés (entrants/sortants, hauteur annoncée) |
| POST | `/network/peers` | `{ "url": "ws://hôte:4000/p2p" }` connexion (avec reconnexion automatique) |

## WebSocket interface : `ws://localhost:4000/ws`

Événements poussés : `{type:"block", height, hash, origin}`, `{type:"tx", hash}`, `{type:"reorg", height}`,
`{type:"mining", status}` (chaque seconde pendant le minage).

## Pseudos

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/names/:nom` | Adresse liée à `@nom` (404 si libre, 400 si format invalide) |

Réserver un pseudo = virement de 1 unité vers `NAMES_ADDRESS` (adresse sans clé, voir `shared/src/names.ts`) avec le libellé `@nom`.
L'annuaire est recalculé depuis les blocs : premier arrivé, premier servi, un pseudo par compte. `/api/address/:a` renvoie `name`, `/api/search/@nom` renvoie l'adresse.

## Minage à distance (programme `frontend/public/mineur/nova-miner.mjs`)

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/mining/work?address=nvc…&hashrate=&threads=` | En-tête du prochain bloc à miner (`id`, `header`). `hashrate`/`threads` : puissance déclarée, affichée en suivi |
| POST | `/api/mining/submit` `{ id, nonce }` | Soumet la solution ; le bloc est validé comme tout autre bloc (409 si refusé, 410 si travail expiré) |
| GET | `/api/mining/address/:a` | Suivi : puissance déclarée (dernière minute), puissance prouvée par les blocs des 24 h, récompenses |

## Pool de minage (nœud d'autorité)

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/pool/work?address=nvc…` | Travail du pool : en-tête (récompense au pool) + `shareDifficulty` (16× plus facile qu'un bloc) |
| POST | `/api/pool/submit` `{ id, nonce }` | Une part ; si c'est aussi un bloc, la récompense (−1 %) est répartie entre les mineurs de la manche par transactions signées |
| GET | `/api/pool/stats` · `/api/pool/miner/:a` | Statistiques du pool · puissance prouvée, part de la manche et paiements reçus d'un mineur |
| GET | `/api/network/miners` | Mineurs solo actifs et puissance déclarée |

## Offre et détenteurs (format attendu par CoinGecko / CoinMarketCap)

| Méthode | Route | Réponse |
|---|---|---|
| GET | `/api/supply/total` | Offre maximale, texte brut (`21000000`) |
| GET | `/api/supply/circulating` | Offre en circulation, texte brut : créés − brûlés − part du fondateur encore verrouillée |
| GET | `/api/supply` | Détail JSON : `max`, `minted`, `burned`, `locked`, `circulating` |
| GET | `/api/richlist?limit=100` | Plus gros soldes, part des NVC créés, pseudo et nom des adresses connues |

## Simulateur de trading DÉMO (prix et argent fictifs, sans lien avec le NVC)

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/demo/market?tf=1\|5\|15\|60&limit=` | Bougies du marché fictif NVC-DÉMO (graine secrète du serveur, la bougie en cours ne montre que le passé) |
| GET | `/api/demo/account/:a` · `/api/demo/leaderboard` | Compte démo (10 000 € démo au départ) · classement |
| POST | `/api/demo/action` | Requête signée (`signDemo`, 60 s, anti-rejeu) : `order` (marché/limite, SL/TP), `cancel`, `protect`, `bot` (NovaScript, exécuté sur le serveur à chaque bougie de 1 min), `reset` |
