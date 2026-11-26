# Mise en ligne gratuite : Render + Neon

- **Neon** (gratuit) garde la blockchain pour toujours (PostgreSQL).
- **Render** (gratuit) fait tourner le site, la banque et la blockchain. Il s'endort après 15 min sans visite :
  la première visite suivante prend ~1 minute, puis tout fonctionne. Rien n'est perdu pendant le sommeil.

1. **Neon** : https://neon.tech → Sign up → créer un projet (région Europe) → copier la *connection string*
   (`postgresql://…?sslmode=require`).
2. **GitHub** : créer un dépôt privé `novacoin` et y envoyer le dossier du projet (GitHub Desktop :
   File → Add local repository → Publish repository).
3. **Mot de passe admin** (sur votre PC, dans le dossier du projet) : `npm install` puis `npm run admin:render`
   → copiez les 2 valeurs affichées, et ajoutez la clé dans Google Authenticator.
4. **Render** : https://render.com → Sign up with GitHub → New → **Blueprint** → choisir le dépôt `novacoin`.
   Remplir : `DATABASE_URL` (Neon), `ADMIN_PASSWORD_HASH`, `ADMIN_TOTP_SECRET` → **Apply**.
   (Sans Blueprint : New → Web Service → Build `npm ci && npm run build`, Start `node scripts/online.mjs --render`,
   Instance **Free**, et les mêmes variables + `NODE_VERSION=22`, `MINER_ADDRESS=<votre adresse nvc…>`.)
5. Après le déploiement (~5 min), Render affiche `https://novacoin-xxxx.onrender.com` : la banque est sur `/banque`.

Le minage démarre tout seul à chaque réveil (`MINER_ADDRESS`). Les virements sont confirmés pendant que le service est éveillé.

## Boutique Nova NFT (`/nft`)

1. Sur votre PC : `npm run shop:key` → copiez `SHOP_PRIVATE_KEY` dans Render → Environment (et `SHOP_PAY_TO` = votre adresse).
2. Envoyez ~10 NVC à l'adresse de la boutique affichée : ils paient les frais de création des NFT.
3. Connectez-vous en admin (Paramètres), puis `/nft/admin` → créez une collection (image, prix en € et en NVC, nombre d'exemplaires).
4. PayPal (facultatif) : **PayPal exige une autorisation préalable pour vendre des NFT** (contactez leur service commercial).
   Une fois autorisé : compte PayPal Business → developer.paypal.com → créez une application → ajoutez dans Render
   `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` et `PAYPAL_ENV=live` (sans `PAYPAL_ENV` : mode test « sandbox »).

Les achats sont confirmés au prochain bloc : il faut qu'au moins un PC mine (Render ne mine pas).

## Miner depuis votre PC

Dans le dossier du projet sur votre PC, fichier `.env` :
```
PEERS=wss://VOTRE-SERVICE.onrender.com/p2p
MINER_ADDRESS=<votre adresse nvc…>
```
puis `npm run dev:backend`. Votre PC télécharge la chaîne, mine, et les blocs sont envoyés au site.
