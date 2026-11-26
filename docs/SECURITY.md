# Sécurité — rapport d'audit NovaCoin

> NovaCoin est un projet **expérimental**. Cet audit a été réalisé par l'assistant de développement,
> pas par un cabinet indépendant. **Aucun site n'est inviolable** : ce document liste ce qui est
> protégé, comment c'est vérifié, et ce qui reste à faire. Référentiels : OWASP ASVS 5.0, OWASP Top 10.

## 1. Architecture et surface d'attaque

| Composant | Exposition | Rôle |
|---|---|---|
| Frontend Next.js (`frontend/`) | Public via Caddy (443) | Wallet, banque, explorateur. Les clés privées vivent **uniquement** dans le navigateur. |
| API Express (`backend/src/api/server.ts`) | Public via Caddy `/api`, `/ws` ; port 4000 lié à `127.0.0.1` en production | Lecture de la chaîne, soumission de tx signées, administration. |
| P2P WebSocket (`/p2p`) | Public via Caddy | Échange de blocs/tx avec d'autres nœuds. |
| SQLite (`data/node.db`) | Fichier local, jamais exposé au réseau | Blocs et index des transactions (données publiques par nature). |
| `.env` | Fichier local, permissions 600 | Hash Argon2id admin, secret 2FA, configuration. |

**Modèle non-custodial.** Le serveur ne détient **aucun compte utilisateur, aucun mot de passe utilisateur,
aucun e-mail, aucune clé privée**. Le mot de passe d'un utilisateur ne sert qu'à chiffrer sa clé dans son
navigateur ; il n'est jamais transmis. Le seul compte côté serveur est celui de **l'administrateur du nœud**.

Points d'entrée : 17 routes REST (`GET` publics en lecture seule ; `POST /transactions` ; `POST` admin),
WebSocket `/ws` (lecture seule) et `/p2p`. Aucun upload de fichier, aucun rendu de gabarit côté serveur,
aucune commande système, aucune requête sortante déclenchée par un utilisateur non admin.

## 2. Vulnérabilités trouvées et corrigées

| # | Gravité | Fichier | Problème | Exploitation possible | Correction | Test |
|---|---|---|---|---|---|---|
| 1 | **Élevée** | `frontend/lib/api.ts`, `backend/src/api/server.ts` | Jeton admin statique stocké en `localStorage`, envoyé en en-tête, sans 2FA, sans expiration ni révocation | Une XSS ou un poste partagé suffit à voler un accès admin permanent | Remplacé par `security/admin.ts` : mot de passe **Argon2id** + **TOTP** obligatoires, session en cookie `HttpOnly; Secure; SameSite=Strict; Path=/api`, ID régénéré à chaque connexion, expiration 30 min d'inactivité / 12 h max, déconnexion et « déconnecter tous les appareils » | `security.test.ts` › administration (8 tests) |
| 2 | **Élevée** | `backend/src/api/server.ts` | Derrière Caddy toutes les requêtes venaient de `127.0.0.1` | Le rate limiting devenait **global** : un seul attaquant pouvait bloquer tout le site ; impossible de bloquer un brute force par IP | `TRUST_PROXY=1` → `trust proxy = loopback` ; IP réelle aussi pour les WebSocket ; sans proxy de confiance `X-Forwarded-For` est ignoré (non falsifiable) | « brute force… chaque IP réelle », « X-Forwarded-For est ignoré » |
| 3 | **Moyenne** | `frontend/lib/wallet.tsx` | Clé du wallet dérivée par PBKDF2 ; 8 caractères minimum ; aucun contrôle des mots de passe fuités | Un coffre volé (vol de `localStorage`) se casse beaucoup plus vite sur GPU | Coffre v2 `shared/src/vault.ts` : **Argon2id** (19 MiB, t=2) + **AES-256-GCM**, adresse authentifiée (AAD), sel unique ; migration automatique des anciens coffres ; 12 caractères min., liste des mots de passe courants, vérification **Have I Been Pwned** (k-anonymat) | « coffre du wallet », « politique », « mots de passe compromis » |
| 4 | **Moyenne** | frontend, API | Aucun en-tête de sécurité | Clickjacking, sniffing MIME, XSS plus facilement exploitable | `frontend/proxy.ts` : **CSP à nonce** + `strict-dynamic`, `frame-ancestors 'none'`, `connect-src` limité au nœud ; HSTS, nosniff, Referrer-Policy, Permissions-Policy, COOP ; API : `default-src 'none'`, `no-store` ; Caddy : HSTS, suppression `Server` | « en-têtes de sécurité » + vérification navigateur (0 violation CSP, iframe bloquée) |
| 5 | **Moyenne** | `backend/src/api/server.ts`, `p2p/network.ts` | Connexions WebSocket et pairs entrants illimités | Saturation mémoire/descripteurs | `/ws` : 20 par IP, 2000 au total, lecture seule ; P2P : 64 pairs entrants, 4 par IP | — (vérifié manuellement) |
| 6 | **Moyenne** | `backend/src/api/server.ts` | `POST /transactions` limité seulement par la limite globale (600/min) | Spam de transactions invalides coûteuses à vérifier | 30 tx/min/IP (`TX_PER_MIN`) | « limite de soumission » |
| 7 | **Moyenne** | `security/admin.ts` | Absence d'anti-CSRF pour les actions admin | Un site tiers pourrait déclencher une action avec la session de l'admin | `SameSite=Strict` + vérification de l'en-tête `Origin` sur chaque action | « CSRF » |
| 8 | **Faible** | `backend/src/index.ts`, `deploy/setup.sh` | Port 4000 du nœud ouvert sur toutes les interfaces | Contournement de Caddy (HTTPS, en-têtes) si le pare-feu est mal configuré | `HOST=127.0.0.1` en production | — |
| 9 | **Faible** | `frontend/lib/bank.ts` | Export CSV sans neutralisation des formules | Une cellule commençant par `=`/`+`/`-`/`@` serait exécutée par Excel (actuellement non exploitable : les libellés commencent toujours par « Virement… ») | Préfixe `'` préventif | — |
| 10 | **Faible** | `shared/src/crypto.ts` | `verifyTxSignature` ne recalculait pas le hash | Aucune en pratique (le nœud vérifiait le hash avant), mais la fonction seule était trompeuse | Recalcul du hash dans la vérification | `mempool.test.ts` › libellé |
| 11 | **Faible** | — | Aucune journalisation de sécurité | Attaques invisibles | `security/audit.ts` : `data/audit.log` (600), événements connexion/échec/refus/actions admin/limitations, **liste blanche de champs** (jamais de secret), alerte `[ALERTE]` après 5 échecs en 15 min | « dépôt : … rien de sensible » |
| 12 | **Faible** | `frontend/lib/wallet.tsx` | Wallet jamais reverrouillé | Poste laissé ouvert | Verrouillage automatique après 15 min d'inactivité | — |

## 3. Preuves demandées

1. **Aucun mot de passe stocké en clair.** Admin : seul `ADMIN_PASSWORD_HASH` (PHC Argon2id) est écrit dans `.env` par
   `npm run admin:setup` (saisie masquée) ; le nœud **refuse de démarrer** si la valeur n'est pas un hash Argon2id
   (test « rejette la configuration d'un mot de passe en clair »). Utilisateurs : aucun mot de passe n'est stocké
   nulle part ; `localStorage` ne contient que le coffre chiffré (test navigateur : clé unique `nova.wallet`,
   ne contenant ni le mot de passe ni la clé privée).
2. **Chaque mot de passe a un hash sécurisé.** Argon2id (RFC 9106) via `@noble/hashes` (bibliothèque auditée),
   sel aléatoire 16 octets par hash, admin m=64 MiB t=3 p=1, wallet m=19 MiB t=2 p=1 (minimum OWASP).
   Comparaison en temps constant. Pas de troncature (test sur 900+ caractères). Hash affaibli refusé.
3. **Mots de passe jamais exposés côté frontend.** Le mot de passe admin n'est envoyé qu'une fois, en HTTPS, au login ;
   aucune réponse API ne contient mot de passe, hash ou secret 2FA (test sur toutes les réponses de connexion et `/info`).
   Le cookie de session est `HttpOnly` : illisible en JavaScript (vérifié dans le navigateur).
4. **Sessions difficiles à voler ou détourner.** 256 bits aléatoires, seul leur SHA-256 est gardé en mémoire,
   `HttpOnly` + `Secure` + `SameSite=Strict` + `Path=/api`, régénération à la connexion (anti-fixation, testé),
   expiration inactivité/absolue (testé), destruction serveur à la déconnexion (testé), 2FA avec anti-rejeu (testé).
5. **Données privées accessibles aux seules personnes autorisées.** Chaque action admin vérifie la session **côté serveur**
   (tests sans session, cookie forgé, session expirée, session révoquée). Les données utilisateurs privées
   (clé, phrase, bénéficiaires, nom) ne quittent pas l'appareil. Les données de la blockchain (soldes, transactions,
   libellés) sont **publiques par conception** : il n'existe pas d'IDOR possible car il n'y a pas de données privées côté serveur.

## 4. Points de la demande non applicables (et pourquoi)

- **Inscription / récupération de mot de passe par e-mail** : il n'y a pas de comptes serveur. La récupération se fait
  par la phrase de 12 mots ; personne (pas même l'administrateur) ne peut réinitialiser un wallet — c'est voulu.
  Il n'y a donc ni e-mail à divulguer ni jeton de réinitialisation à voler.
- **Chiffrement des sauvegardes** : la base ne contient que la blockchain, publique par nature ; la chiffrer n'apporte
  aucune confidentialité. `audit.log` (adresses IP) n'est pas inclus dans les sauvegardes et reste en 600.
- **Uploads de fichiers** : aucun.
- **NoSQL / LDAP / SSTI / commande système** : aucun de ces composants n'existe dans le projet.
- **Rôles utilisateurs** : un seul rôle privilégié (admin du nœud) ; aucun moyen côté API de créer ou modifier un rôle.

## 5. Tests exécutés

`npm test` : **51 tests, tous réussis** (dont 21 de sécurité dans `tests/security.test.ts`), plus un test
navigateur en mode production (CSP active) : 0 violation CSP, iframe bloquée, mot de passe faible refusé,
coffre Argon2id, cookie HttpOnly/Secure/Strict illisible en JS, minage refusé sans session puis accepté,
« déconnecter tous les appareils », banque fonctionnelle. `npm audit` : 0 vulnérabilité connue.

## 6. Risques qui restent

| Gravité | Risque | Mitigation possible |
|---|---|---|
| Moyenne | **P2P** : un pair malveillant peut envoyer une très longue chaîne (revalidation coûteuse) ; pas de protection Sybil/eclipse | Synchronisation « headers-first », pairs de confiance, checkpoints |
| Moyenne | **Navigateur compromis** (extension, malware) : peut lire la clé une fois le wallet déverrouillé | Hors de portée d'un site web ; conseiller un appareil sain |
| Moyenne | **Sessions admin en mémoire** : perdues au redémarrage (sécurisé, mais déconnexion) ; un seul serveur | Acceptable pour un nœud unique |
| Faible | `style-src 'unsafe-inline'` (requis par les animations) | Pas d'exécution de code via CSS ; à durcir si les animations sont retirées |
| Faible | Rate limiting en mémoire : remis à zéro au redémarrage, non partagé entre plusieurs serveurs | Stockage Redis si plusieurs nœuds API |
| Faible | Le service Have I Been Pwned peut être injoignable : la vérification est alors ignorée (politique locale toujours appliquée) | — |
| Info | La blockchain n'a pas été auditée par un tiers (consensus, cryptographie, P2P) | Audit indépendant avant toute valeur réelle |

## 7. Configuration manuelle requise

1. **Pare-feu Oracle (Security List)** : n'ouvrir que **80 et 443** (et 22 pour SSH). Ne jamais ouvrir 3000 ni 4000.
2. **SSH** : garder la clé privée hors du dépôt ; idéalement restreindre le port 22 à votre IP dans la Security List.
3. **Admin** : `setup.sh` lance `npm run admin:setup` (mot de passe ≥ 12 caractères, refus des mots de passe fuités)
   et affiche un QR code à scanner dans une application 2FA. **Sauvegardez la clé 2FA** (sinon : relancer `admin:setup` sur le serveur).
4. **Rotation des secrets** : relancer `npm run admin:setup` puis `sudo systemctl restart nova-node` (nouveau hash,
   nouveau secret 2FA, toutes les sessions fermées). À faire immédiatement si `.env` a pu fuiter.
5. **Mises à jour** : `sudo apt-get upgrade` régulièrement sur le serveur ; `npm audit` avant chaque mise à jour du projet.
6. **Surveillance** : `journalctl -u nova-node | grep ALERTE` et `data/audit.log`. Des alertes par e-mail ou téléphone
   nécessitent un service externe (non configuré).
7. **Données personnelles (RGPD)** : `audit.log` contient des adresses IP. Définissez une durée de conservation
   (ex. 90 jours, via `logrotate`) et mentionnez-la dans vos mentions légales.

## 8. Risques liés à l'hébergeur

- **Oracle Cloud Free Tier** : Oracle peut récupérer des instances gratuites jugées inactives et suspendre un compte
  sans préavis ; gardez une copie de la chaîne ailleurs (nœud sur votre PC avec `PEERS=wss://…/p2p`, sauvegardes copiées).
- **sslip.io** : domaine gratuit dépendant d'un tiers ; pour un service public, utilisez votre propre nom de domaine.
- **Let's Encrypt** : certificats renouvelés automatiquement par Caddy (vérifier que les ports 80/443 restent ouverts).

## 9. Avant toute mise en production avec de vrais utilisateurs

- Audit indépendant (application **et** consensus/cryptographie de la blockchain).
- Nom de domaine propre, mentions légales, politique de confidentialité.
- Vérification du cadre réglementaire (MiCA / AMF) si des NVC sont proposés au public.
- Plan de réponse aux incidents (qui fait quoi si l'admin ou le serveur est compromis).
