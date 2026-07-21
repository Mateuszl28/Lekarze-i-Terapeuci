#!/usr/bin/env bash
#
# Wdrozenie srodowiska demonstracyjnego na serwer.
#
#   ./wdroz.sh <uzytkownik@host>
#   ./wdroz.sh root@212.132.124.0
#
# Skrypt:
#  1. sprawdza, ze na serwerze jest docker,
#  2. znajduje dwa WOLNE porty (frontend, API) - pytajac serwer, nie zgadujac,
#  3. kopiuje kod obu aplikacji,
#  4. generuje jednorazowe sekrety,
#  5. buduje i uruchamia kontenery,
#  6. wypisuje adres i dane logowania.
#
# Nie dotyka zadnego innego projektu na serwerze - wszystko jest w osobnej
# sieci i wolumenie dockerowym o nazwach lekarze_demo_*.

set -euo pipefail

CEL="${1:-}"
if [ -z "$CEL" ]; then
  echo "Uzycie: ./wdroz.sh <uzytkownik@host>"
  exit 1
fi

HOST="${CEL#*@}"
KATALOG_ZDALNY="~/lekarze-demo"
SSH_OPTS="-o StrictHostKeyChecking=accept-new -o ConnectTimeout=15"

echo "==> Sprawdzam dostep i docker na serwerze"
ssh $SSH_OPTS "$CEL" 'command -v docker >/dev/null 2>&1 || { echo "BRAK dockera na serwerze"; exit 1; }; docker --version'

echo "==> Szukam dwoch wolnych portow na serwerze"
# Pytamy serwer, ktore porty NIE nasluchuja. Sprawdzenie z zewnatrz bywa mylone
# przez firewall, dlatego robimy to na miejscu przez ss.
PORTY=$(ssh $SSH_OPTS "$CEL" '
  zajete=$(ss -tlnH 2>/dev/null | grep -oE ":[0-9]+ " | tr -d ": " | sort -un)
  wolne=""
  for p in 8090 8091 8092 8093 4010 4011 5010 5011 9010 9011; do
    if ! echo "$zajete" | grep -qx "$p"; then wolne="$wolne $p"; fi
    n=$(echo $wolne | wc -w); if [ "$n" -ge 2 ]; then break; fi
  done
  echo $wolne
')
PORT_FRONT=$(echo $PORTY | awk "{print \$1}")
PORT_API=$(echo $PORTY | awk "{print \$2}")
if [ -z "${PORT_FRONT:-}" ] || [ -z "${PORT_API:-}" ]; then
  echo "Nie znalazlem dwoch wolnych portow z listy kandydatow."
  exit 1
fi
echo "    frontend -> $PORT_FRONT,  API -> $PORT_API"

echo "==> Kopiuje kod na serwer (bez node_modules, .git, .env)"
ssh $SSH_OPTS "$CEL" "mkdir -p $KATALOG_ZDALNY/backend $KATALOG_ZDALNY/frontend"

# Kod aplikacji bierzemy z sasiednich katalogow repo. rsync pomija to,
# czego kontener nie potrzebuje i czego nie wolno wywozic (.env, .git).
WYKLUCZ="--exclude=node_modules --exclude=.git --exclude=.next --exclude=.env --exclude=.env.* --exclude=private-uploads --exclude=uploads/cvs"

if command -v rsync >/dev/null 2>&1; then
  rsync -az --delete $WYKLUCZ -e "ssh $SSH_OPTS" ../backend/  "$CEL:$KATALOG_ZDALNY/backend/"
  rsync -az --delete $WYKLUCZ -e "ssh $SSH_OPTS" ../frontend/ "$CEL:$KATALOG_ZDALNY/frontend/"
else
  # Bez rsync (czesty brak na Windows) - pakujemy tar i rozpakowujemy zdalnie.
  echo "    rsync niedostepny, uzywam tar+ssh"
  tar czf - $WYKLUCZ -C ../backend .  | ssh $SSH_OPTS "$CEL" "tar xzf - -C $KATALOG_ZDALNY/backend"
  tar czf - $WYKLUCZ -C ../frontend . | ssh $SSH_OPTS "$CEL" "tar xzf - -C $KATALOG_ZDALNY/frontend"
fi

# Pliki wdrozeniowe (Dockerfile, compose, start-demo) nadpisuja/uzupelniaja kod.
scp $SSH_OPTS docker-compose.yml     "$CEL:$KATALOG_ZDALNY/docker-compose.yml"
scp $SSH_OPTS backend/Dockerfile     "$CEL:$KATALOG_ZDALNY/backend/Dockerfile"
scp $SSH_OPTS backend/start-demo.js  "$CEL:$KATALOG_ZDALNY/backend/start-demo.js"
scp $SSH_OPTS frontend/Dockerfile    "$CEL:$KATALOG_ZDALNY/frontend/Dockerfile"

echo "==> Generuje jednorazowe sekrety i plik .env dla compose"
ssh $SSH_OPTS "$CEL" "cat > $KATALOG_ZDALNY/.env <<ENVEOF
PORT_FRONT=$PORT_FRONT
PORT_API=$PORT_API
JWT_SECRET=\$(openssl rand -hex 32)
JWT_REFRESH_SECRET=\$(openssl rand -hex 32)
ENCRYPTION_KEY=\$(openssl rand -hex 32)
PAYMENT_LINK_SECRET=\$(openssl rand -hex 32)
ENVEOF
chmod 600 $KATALOG_ZDALNY/.env"

echo "==> Buduje i uruchamia kontenery (moze potrwac kilka minut)"
ssh $SSH_OPTS "$CEL" "cd $KATALOG_ZDALNY && (docker compose up -d --build || docker-compose up -d --build)"

echo
echo "======================================================================"
echo "  Demo uruchomione."
echo "  Panel:  http://$HOST:$PORT_FRONT/admin"
echo "  Logowanie administratora: admin@demo.pl / demo-admin-2026"
echo "  Logowanie handlowca:      handlowiec@demo.pl / demo-handlowiec-2026"
echo
echo "  Dane sa fikcyjne. Platnosci wylaczone (brak kluczy Stripe)."
echo "  Zatrzymanie:  ssh $CEL 'cd $KATALOG_ZDALNY && docker compose down'"
echo "======================================================================"
