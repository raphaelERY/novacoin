#!/usr/bin/env bash
# Installe NovaCoin sur un serveur Ubuntu (testé pour Oracle Cloud Always Free).
# Usage : bash setup.sh            (domaine gratuit auto : nova-<ip>.sslip.io)
#         bash setup.sh mondomaine.fr
set -euo pipefail

APP=/opt/nova-coin
ZIP=$(ls -t "$HOME"/nova-coin*.zip 2>/dev/null | head -1)
[ -n "$ZIP" ] || { echo "Envoyez d'abord le zip nova-coin dans $HOME (voir deploy/README.md)"; exit 1; }
echo "==> Archive : $ZIP"

IP=$(curl -fsS https://api.ipify.org)
DOMAIN="${1:-nova-${IP//./-}.sslip.io}"
echo "==> Domaine : $DOMAIN"

echo "==> Paquets système, Node.js 22, Caddy"
sudo apt-get update -y
sudo apt-get install -y curl unzip ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https iptables-persistent qrencode
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | sudo gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update -y && sudo apt-get install -y caddy
fi

if [ "$(free -m | awk '/Mem:/{print $2}')" -lt 3000 ] && [ ! -f /swapfile ]; then
  echo "==> Ajout de 2 Go de swap (petite machine)"
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "==> Pare-feu : ouverture des ports 80 et 443"
for port in 80 443; do
  sudo iptables -C INPUT -p tcp --dport $port -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 1 -p tcp --dport $port -j ACCEPT
done
sudo netfilter-persistent save

echo "==> Code dans $APP"
TMP=$(mktemp -d); unzip -q "$ZIP" -d "$TMP"
SRC=$(dirname "$(find "$TMP" -maxdepth 3 -name package.json -path '*nova-coin/package.json' | head -1)")
sudo mkdir -p "$APP" && sudo chown "$USER" "$APP"
cp -r "$SRC"/. "$APP"/ && rm -rf "$TMP"
cd "$APP"

if [ ! -f .env ]; then
  # HOST=127.0.0.1 : le nœud n'écoute que derrière Caddy ; TRUST_PROXY=1 : vraie IP client pour le rate limiting
  printf 'PORT=4000\nHOST=127.0.0.1\nTRUST_PROXY=1\nCORS_ORIGIN=https://%s\nRATE_LIMIT_PER_MIN=600\nTX_PER_MIN=30\n' "$DOMAIN" > .env
fi
chmod 600 .env
mkdir -p data && chmod 700 data

echo "==> Installation et build (quelques minutes)"
npm ci
NEXT_PUBLIC_API_URL="https://$DOMAIN" npm run build

if ! grep -q '^ADMIN_PASSWORD_HASH=' .env; then
  echo "==> Compte administrateur (mot de passe + double authentification)"
  npm run --silent admin:setup < /dev/tty
fi
SECRET=$(grep '^ADMIN_TOTP_SECRET=' .env | cut -d"'" -f2)
echo "Scannez ce QR code avec votre application d'authentification :"
qrencode -t ANSIUTF8 "otpauth://totp/NovaCoin:admin?secret=$SECRET&issuer=NovaCoin&algorithm=SHA1&digits=6&period=30" || true

echo "==> Services"
sudo tee /etc/systemd/system/nova-node.service >/dev/null <<UNIT
[Unit]
Description=NovaCoin node
After=network-online.target
[Service]
User=$USER
WorkingDirectory=$APP/backend
ExecStart=$(command -v node) --disable-warning=ExperimentalWarning --import tsx src/index.ts
Restart=always
# durcissement systemd : pas d'élévation de privilèges, système et /home en lecture seule
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true
[Install]
WantedBy=multi-user.target
UNIT
sudo tee /etc/systemd/system/nova-web.service >/dev/null <<UNIT
[Unit]
Description=NovaCoin web
After=network-online.target
[Service]
User=$USER
WorkingDirectory=$APP/frontend
ExecStart=$APP/node_modules/.bin/next start -H 127.0.0.1 -p 3000
Restart=always
# durcissement systemd : pas d'élévation de privilèges, système et /home en lecture seule
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true
[Install]
WantedBy=multi-user.target
UNIT
sed "s/{DOMAIN}/$DOMAIN/" "$APP/deploy/Caddyfile" | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now nova-node nova-web
sudo systemctl restart nova-node nova-web caddy

echo "==> Sauvegarde automatique chaque nuit à 3h17 (14 conservées dans $APP/data/backups)"
( crontab -l 2>/dev/null | grep -v nova-backup; echo "17 3 * * * cd $APP && $(command -v npm) run backup >> $APP/data/backup.log 2>&1 # nova-backup" ) | crontab -

echo
echo "============================================================"
echo " NovaCoin en ligne : https://$DOMAIN"
echo " Pairs P2P         : wss://$DOMAIN/p2p"
echo " Administration : Paramètres → Administration (mot de passe + code 2FA)"
echo " Journal de sécurité : $APP/data/audit.log | Logs : journalctl -u nova-node -f"
echo "============================================================"
