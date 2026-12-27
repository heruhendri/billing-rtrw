#!/usr/bin/env bash
set -euo pipefail

# Billing RTRW & RADIUS Manager (AliJayaNet) — 1-Command Installer (Ubuntu / Debian)
REPO_URL="${REPO_URL:-https://git.alijaya.com/alijayanet/billing-rtrw.git}"
INSTALL_DIR="${INSTALL_DIR:-/opt/billing-rtrw}"
PORT="${PORT:-3001}"

if [ "$(id -u)" -ne 0 ]; then
  echo "Jalankan dengan sudo: curl -sSL https://git.alijaya.com/alijayanet/billing-rtrw/raw/branch/main/install.sh | sudo bash"
  exit 1
fi

echo "==> [1/5] Memeriksa Node.js (>=20), build tools & git..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl git build-essential python3

NODE_MAJ="$(node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/' || echo 0)"
if [ "${NODE_MAJ}" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y -qq nodejs
fi

if ! command -v pm2 >/dev/null 2>&1; then
  npm install -g pm2
fi

echo "==> [2/5] Menyiapkan source di ${INSTALL_DIR}..."
if [ -d "${INSTALL_DIR}/.git" ]; then
  git -C "${INSTALL_DIR}" pull --ff-only
elif [ -f "./app-customer.js" ] && [ -f "./package.json" ]; then
  mkdir -p "${INSTALL_DIR}"
  cp -a ./* "${INSTALL_DIR}/"
else
  git clone --depth 1 "${REPO_URL}" "${INSTALL_DIR}"
fi

cd "${INSTALL_DIR}"

echo "==> [3/5] Menginstall dependency npm..."
if [ -f "package-lock.json" ]; then
  npm ci --omit=dev
else
  npm install --omit=dev
fi

echo "==> [4/5] Menyiapkan settings.json bersih dengan secret acak (data lama tidak ditimpa)..."
if [ ! -f "settings.json" ]; then
  cp settings.example.json settings.json
  PORT="${PORT}" node -e '
    const fs = require("fs");
    const crypto = require("crypto");
    const s = JSON.parse(fs.readFileSync("settings.json", "utf8"));
    const rnd = (n = 24) => crypto.randomBytes(n).toString("hex");
    s.server_port = parseInt(process.env.PORT || "3001", 10);
    s.cookie_secure = false; // Ubah ke true bila sudah memakai HTTPS / Cloudflare Tunnel
    s.session_secret = rnd(24);
    s.radius_secret = "rad_" + rnd(10);
    s.admin_api_key = "api_" + rnd(16);
    s.webhook_secret = "wh_" + rnd(16);
    s.admin_password = rnd(6);
    fs.writeFileSync("settings.json", JSON.stringify(s, null, 2));
    console.log("==> [INFO] Password Admin Awal:", s.admin_password, "(SEGERA catat & ganti!)");
  '
fi

mkdir -p database logs backups data public/uploads/payment_proofs public/uploads/tickets public/uploads/attendance public/uploads/qris

echo "==> [5/5] Menjalankan aplikasi dengan PM2 (fork mode, 1 instance)..."
pm2 start ecosystem.config.js --update-env || pm2 restart billing --update-env
pm2 save

# Ping anonim (+1 angka saja, tanpa IP/data perangkat)
curl -fsS --max-time 3 "https://badges.alijaya.com/hit/billing-rtrw" >/dev/null 2>&1 || true

IP_LOCAL="$(hostname -I 2>/dev/null | awk '{print $1}')"
echo ""
echo "=========================================================="
echo "  Billing RTRW & RADIUS berhasil terpasang!"
echo "=========================================================="
echo "  Akses Web   : http://${IP_LOCAL:-IP-SERVER}:${PORT}"
echo "  Admin User  : admin (cek password di ${INSTALL_DIR}/settings.json)"
echo "  Status PM2  : pm2 status"
echo "  Log PM2     : pm2 logs billing"
echo "=========================================================="
