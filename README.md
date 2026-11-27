# NovaCoin (NVC)

Blockchain **Proof of Work indépendante**, écrite en TypeScript, avec son nœud (API REST + WebSocket + réseau P2P),
son mineur multi-thread, ses wallets ed25519 et une interface web (wallet, minage, explorateur).

> ⚠️ **Projet expérimental.** NovaCoin n'a fait l'objet d'aucun audit de sécurité indépendant.
> Ne l'utilisez pas pour stocker ou échanger une valeur réelle.

## Démarrage

Prérequis : **Node.js ≥ 22.5** (SQLite intégré `node:sqlite`, aucune compilation native).

```bash
npm install
```

```bash
npm run dev
```

- Interface : http://localhost:3000
- **Banque en ligne** : http://localhost:3000/banque (comptes, virements avec libellé, bénéficiaires, relevés CSV/PDF, RIB)
- **Pseudos** : `@lea` au lieu de `nvc…` (Banque → RIB → Choisir mon pseudo) ; liens et QR de paiement pré-remplis
- **Réseau** : http://localhost:3000/reseau · **Kit de marque** : /marque · **Bug bounty** : /bug-bounty
- **Nœud à télécharger** : `npm run build:node` → `frontend/public/noeud/nova-node.mjs` (un seul fichier) + `lancer-noeud.bat`
- **Minage** : http://localhost:3000/mining → programme à télécharger (`lancer-mineur.bat`), suivi dans la banque
- **Transparence** : http://localhost:3000/transparence (part du créateur verrouillée, en direct)
- API du nœud : http://localhost:4000/api
- P2P : `ws://localhost:4000/p2p`

Ensuite : **Wallet → Créer un wallet**, puis **Minage → Démarrer**. Le premier bloc arrive en quelques secondes ;
la difficulté remonte ensuite automatiquement vers le temps cible de 60 s.

### Autres commandes

| Commande | Rôle |
|---|---|
| `npm run prod` | **Version rapide** (production) : compile une fois puis lance. À utiliser au quotidien |
| `npm test` | Tests automatisés (Vitest) : crypto, consensus, mempool, mineur, API, P2P |
| `npm run typecheck` | Vérification TypeScript backend + frontend |
| `npm run build` puis `npm start` | Mode production |
| `docker compose up --build` | 2 nœuds connectés en P2P + interface (ports 4000, 4001, 3000) |

### Lancer plusieurs nœuds en local

```bash
PORT=4001 DB_PATH=./data/node2.db PEERS=ws://localhost:4000/p2p npm run dev:backend
```

Ou depuis l'interface : **Paramètres → Réseau P2P → Connecter** (`ws://hôte:port/p2p`).

## Paramètres

Les paramètres de consensus sont dans [`shared/src/config.ts`](shared/src/config.ts) :

| Paramètre | Valeur |
|---|---|
| Nom / symbole | NovaCoin / NVC |
| Décimales | 8 (1 NVC = 100 000 000 unités) |
| Offre maximale | **21 000 000 NVC**, jamais plus (vérifié au démarrage du nœud) |
| Premine (bloc genesis) | 12 600 000 NVC (60 %) pour `premineAddress` |
| Vesting du premine | À partir du 1er décembre 2026 : 1 000 000 NVC libérés tous les 30 jours (13 tranches), règle de consensus |
| Récompense initiale | 20 NVC (8 400 000 NVC au total pour les mineurs) |
| Halving | tous les 210 000 blocs |
| Temps cible | 60 s |
| Difficulté initiale | 2 000 000 hashes attendus, réajustée à chaque bloc |
| Frais minimum | 1 000 unités (0,00001 NVC) |

Modifier un paramètre de consensus change le bloc genesis : supprimez alors `data/` (la base du nœud).
Les paramètres propres au nœud (port, base, pairs, CORS, rate limit) sont dans `.env` (voir [`.env.example`](.env.example)).

## Structure

```
nova-coin/
├── shared/      config de consensus, types, crypto (ed25519, SHA-256, adresses, signatures), montants
├── backend/     nœud : blockchain, mempool, mineur (Worker Threads), P2P, API REST/WebSocket, SQLite
├── frontend/    Next.js + Tailwind + Framer Motion + Recharts
├── tests/       tests Vitest
└── docs/        architecture, protocole, API, sécurité
```

Mise en ligne : **gratuite** avec Render + Neon → [deploy/RENDER.md](deploy/RENDER.md) · serveur Linux → [deploy/README.md](deploy/README.md)

Documentation : [Architecture & consensus](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Sécurité](docs/SECURITY.md)
