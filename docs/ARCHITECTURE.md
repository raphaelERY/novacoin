# Architecture & consensus

## Modules

| Module | Fichier | Rôle |
|---|---|---|
| Config | `shared/src/config.ts` | Paramètres de consensus partagés nœud/interface |
| Crypto | `shared/src/crypto.ts` | Clés ed25519, BIP39, adresses, hash/signature des tx, Merkle, PoW |
| Montants | `shared/src/amount.ts` | Conversion NVC ⇄ unités en `bigint` (jamais de flottants) |
| Validation | `backend/src/core/validation.ts` | Contrôle de forme strict, règles de tx, état des comptes |
| Blockchain | `backend/src/core/blockchain.ts` | Genesis, validation de blocs/chaîne, difficulté, halving, réorganisation |
| Mempool | `backend/src/core/mempool.ts` | Tx en attente, anti double dépense, sélection par frais |
| Mineur | `backend/src/mining/` | Orchestrateur + `worker.mjs` (un Worker Thread par cœur) |
| P2P | `backend/src/p2p/network.ts` | Réseau WebSocket entre nœuds |
| API | `backend/src/api/server.ts` | REST + WebSocket `/ws` (interface) + `/p2p` (pairs) |
| Stockage | `backend/src/db/store.ts` | SQLite : blocs + index des transactions par adresse |
| Nœud | `backend/src/node.ts` | Relie le tout ; point d'entrée unique des blocs et tx |

## Modèle de données

**Modèle à comptes** (comme Ethereum) : chaque adresse a un solde et un nonce.

- **Adresse** : `nvc` + 40 hex (`sha256(clé publique)[0..20]`) + 8 hex de checksum (`sha256(corps)[0..4]`).
- **Wallet** : phrase BIP39 de 12 mots → graine → 32 premiers octets = clé privée ed25519.
  Une clé privée hex peut aussi être importée directement.
- **Transaction** : `from, to, amount, fee, nonce, timestamp, publicKey, hash, signature`.
  `hash = sha256(from|to|amount|fee|nonce|timestamp|publicKey)`, signé en ed25519.
  Montants en chaînes d'entiers (unités de 10⁻⁸ NVC).
- **Bloc** : `height, previousHash, timestamp, merkleRoot, difficulty, nonce, miner, hash, transactions`.
  `hash = sha256(height|previousHash|timestamp|merkleRoot|difficulty|miner|nonce)`.
  La première transaction est la **coinbase** (`from = COINBASE`), qui paie récompense + frais au mineur.

## Règles de consensus

Un bloc est accepté seulement si :

1. sa forme est valide (types, hex, entiers sûrs) ;
2. `height = précédent + 1` et `previousHash = hash du précédent` ;
3. `timestamp ≥ précédent` et `≤ maintenant + 120 s` ;
4. `difficulty` est exactement celle calculée par la règle de réajustement ;
5. `hash` est recalculé à l'identique et `hash ≤ 2²⁵⁶ / difficulty` (Proof of Work) ;
6. la racine de Merkle correspond, pas de tx dupliquée, au plus `maxTxPerBlock` tx ;
7. chaque transaction est valide **appliquée dans l'ordre** sur l'état (signature, adresse ↔ clé publique,
   nonce exact, solde suffisant, frais ≥ minimum, montant > 0) ;
8. la coinbase vaut exactement `récompense(hauteur) + Σ frais`.

**Genesis** : déterministe, dérivé uniquement de la config (horodatage fixe, aucune transaction, exempté de PoW).
Deux nœuds avec la même config ont le même genesis ; les pairs au genesis différent sont refusés.

**Premine & vesting** : le genesis crédite 12 600 000 NVC à `premineAddress`. Une transaction de cette adresse
n'est valide que si le solde restant ≥ part encore bloquée à l'horodatage du bloc
(`lockedPremine` : 1/24 libéré tous les 30 jours dès `vestingStart`). Les NVC minés ou reçus ensuite ne sont jamais bloqués.

**Récompense** : `50 NVC >> floor(hauteur / 210 000)` (halving), calculée en `bigint`.

**Difficulté** (réajustée à chaque bloc) :
`nouvelle = Σ difficultés des 10 derniers blocs × 60 s / durée réelle de ces blocs`,
bornée entre ÷4 et ×4 de la précédente et ≥ `minDifficulty`. Le genesis est exclu de la fenêtre.

**Choix de chaîne** : la chaîne valide de plus grand **travail cumulé** (Σ difficultés) l'emporte.
En cas de réorganisation, les tx des blocs abandonnés retournent en mempool si elles restent valides.

## Double dépense

- Le **nonce** de compte rend chaque transaction unique et non rejouable.
- En **mempool**, une tx n'est acceptée que si elle est valide une fois appliquée après toutes les tx
  en attente du même émetteur (nonce suivant, solde restant suffisant).
- Dans un **bloc**, les tx sont appliquées séquentiellement sur une copie de l'état : un bloc qui dépense deux fois est rejeté entier.

## Minage

`Miner` crée N Worker Threads. Chaque worker reçoit `préfixe du header + cible` et teste
`sha256(préfixe + nonce)` sur les nonces `i, i+N, i+2N…`. Les workers remontent leur nombre de hashes
(hashrate glissant sur 5 s). Un nouveau bloc ou une nouvelle tx relance un gabarit de bloc.

## Protocole P2P (WebSocket, JSON)

| Message | Effet |
|---|---|
| `HELLO {genesis, height, work}` | Échangé à la connexion ; si le pair a plus de travail → `GET_CHAIN` |
| `BLOCK {block}` | Bloc prolongeant la pointe : validé, ajouté, relayé. Sinon, si plus haut → `GET_CHAIN` |
| `TX {tx}` | Validée par la mempool puis relayée |
| `GET_CHAIN` / `CHAIN {blocks}` | Synchronisation : la chaîne reçue est revalidée depuis le genesis |
| `GET_MEMPOOL` / `MEMPOOL {txs}` | Partage des tx en attente |

Protections : taille max des messages, 300 messages/s max par pair, JSON invalide ou genesis différent ⇒ déconnexion.
Les connexions sortantes se reconnectent toutes les 5 s.

Limite connue : la synchronisation télécharge la chaîne complète (simple et sûr, mais coûteux sur une très longue chaîne ;
une synchro « headers-first » serait l'étape suivante).
