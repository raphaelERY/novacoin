# Mise en ligne (Oracle Cloud Always Free)

1. Créez une instance **Ubuntu 24.04**, forme **VM.Standard.A1.Flex** (2 OCPU, 12 Go de RAM : gratuit),
   en téléchargeant la clé SSH privée proposée.
2. Dans le réseau virtuel (VCN) → *Security List* → ajoutez deux règles d'entrée TCP depuis `0.0.0.0/0` : ports **80** et **443**.
3. Depuis Windows (PowerShell), envoyez le projet puis connectez-vous :
   ```
   scp -i CHEMIN\ssh-key.key nova-coin-v7.zip ubuntu@IP_DU_SERVEUR:
   ssh -i CHEMIN\ssh-key.key ubuntu@IP_DU_SERVEUR
   ```
4. Sur le serveur :
   ```
   unzip -o -j nova-coin-v7.zip '*/deploy/setup.sh' -d . && bash setup.sh
   ```
   Le script vous demande de **choisir le mot de passe administrateur** (saisie masquée, 12 caractères min.)
   puis affiche un **QR code à scanner** dans une application d'authentification (Google Authenticator, Aegis…).
   À la fin, il affiche l'adresse du site (`https://nova-…sslip.io`).
5. Sur le site : **Paramètres → Administration du nœud** (mot de passe + code à 6 chiffres), puis **Minage → Démarrer**.

Changer le mot de passe ou le code 2FA : `cd /opt/nova-coin && npm run admin:setup && sudo systemctl restart nova-node`.

Mise à jour : renvoyez le zip puis relancez `bash setup.sh` (la base et `.env` sont conservés).
Logs : `journalctl -u nova-node -f`.

## Données : rien ne repart à zéro

- La chaîne est dans `/opt/nova-coin/data/node.db`. Mettre à jour le site (`bash setup.sh` avec un nouveau zip),
  redémarrer le serveur ou les services **ne l'efface jamais**. `.env` (mot de passe admin) est conservé aussi.
- Le premine est dans le bloc genesis (dans le code) : il existe toujours, quoi qu'il arrive aux données.
- Ne modifiez **pas** les paramètres de consensus de `shared/src/config.ts` après la mise en ligne
  (récompense, premine, genesis…) : le nœud refuserait alors de démarrer (il n'efface rien).
  Le design, les pages et l'API peuvent être modifiés librement.

### Sauvegardes

Automatiques chaque nuit (`data/backups/`, 14 conservées). Manuelle : `cd /opt/nova-coin && npm run backup`.

Copier la dernière sauvegarde sur votre PC (PowerShell) :
```
scp -i CHEMIN\ssh-key.key "ubuntu@IP_DU_SERVEUR:/opt/nova-coin/data/backups/*.db" .
```

Restaurer une sauvegarde sur le serveur :
```
sudo systemctl stop nova-node
cp /opt/nova-coin/data/backups/node-XXXX.db /opt/nova-coin/data/node.db
rm -f /opt/nova-coin/data/node.db-wal /opt/nova-coin/data/node.db-shm
sudo systemctl start nova-node
```

### Copie en direct sur votre PC

Votre nœud local peut garder une copie complète et à jour de la chaîne : dans `nova-coin\.env` sur le PC, mettez
`PEERS=wss://VOTRE_DOMAINE/p2p` puis `npm run dev`. Si le serveur disparaît, cette copie suffit à le recréer
(le nouveau serveur se resynchronise depuis votre PC).

# Alternative sans carte bancaire : votre PC + Tailscale Funnel

Gratuit, connexion avec un compte Google/Microsoft, lien HTTPS fixe. Le PC doit rester allumé.

1. Installez Tailscale : https://tailscale.com/download/windows, puis connectez-vous.
2. Dans le dossier du projet : `npm install` puis `npm run online`.
   La première fois, choisissez le mot de passe administrateur et scannez le code 2FA (clé affichée).
3. Dans une **autre** invite de commandes : `tailscale funnel --bg 4000`
   (la première fois, Tailscale ouvre une page pour autoriser Funnel : acceptez).
4. Tailscale affiche votre adresse `https://<nom-du-pc>.<…>.ts.net` : c'est le lien de votre banque (`…/banque`).

Seul le port 4000 local est exposé, en HTTPS, par Tailscale. Le site et le nœud n'écoutent que sur `127.0.0.1`.
Limite connue : Tailscale ne transmet pas forcément l'IP réelle des visiteurs ; les limites de débit peuvent alors
s'appliquer à tous les visiteurs ensemble.
