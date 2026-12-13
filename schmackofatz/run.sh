#!/usr/bin/env bash
set -euo pipefail

OPTIONS=/data/options.json
opt() { jq -r --arg k "$1" '.[$k] // empty' "$OPTIONS"; }
log() { echo "[schmackofatz] $*"; }

# --- Projekt-Root in /data ----------------------------------------------------
# Typst löst Symlinks auf und weist alles außerhalb von --root ab. Die Bilder
# müssen deshalb als echtes Verzeichnis im Projekt-Root liegen, und der liegt
# hier in /data, damit Bilder Updates überdauern und im HA-Backup landen.
# templates/ und fonts/ kommen bei jedem Start frisch aus dem Image.
ROOT=/data/root
mkdir -p "$ROOT/assets"
rm -rf "$ROOT/templates" "$ROOT/fonts"
cp -r /app/templates /app/fonts "$ROOT/"
export RECIPE_PROJECT_ROOT="$ROOT"
export RECIPE_DB_PATH=/data/library.db

# --- Geheimnis für verschlüsselte Felder ---------------------------------------
# Verschlüsselt Bring-Passwörter und Google-Refresh-Tokens. Darf sich nie ändern,
# deshalb einmalig erzeugt und in /data abgelegt statt in den Optionen.
if [ ! -s /data/auth_secret ]; then
  head -c 32 /dev/urandom | base64 > /data/auth_secret
  chmod 600 /data/auth_secret
  log "AUTH_SECRET neu erzeugt."
fi
AUTH_SECRET="$(cat /data/auth_secret)"
export AUTH_SECRET

# --- Optionen -------------------------------------------------------------------
ORIGIN="$(opt origin)"
HA_EXTERNAL_URL="$(opt ha_external_url)"
export ORIGIN HA_EXTERNAL_URL
export HA_INTERNAL_URL=http://homeassistant:8123
GOOGLE_CLIENT_ID="$(opt google_client_id)"
GOOGLE_CLIENT_SECRET="$(opt google_client_secret)"
GEMINI_API_KEY="$(opt gemini_api_key)"
CLOUDFLARE_ACCOUNT_ID="$(opt cloudflare_account_id)"
CLOUDFLARE_API_TOKEN="$(opt cloudflare_api_token)"
export GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GEMINI_API_KEY CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_API_TOKEN
export BODY_SIZE_LIMIT=25M

# --- Drive-Spiegel (optional) ---------------------------------------------------
export RCLONE_CONFIG=/config/rclone.conf
export DRIVE_REMOTE=drive
DRIVE_FOLDER="$(opt drive_folder)"
export DRIVE_FOLDER
if [ "$(jq -r '.drive_sync' "$OPTIONS")" = "true" ]; then
  if [ -s "$RCLONE_CONFIG" ]; then
    export RECIPE_SYNC=1
    log "Drive-Spiegel aktiv (${DRIVE_REMOTE}:${DRIVE_FOLDER})."
  else
    log "WARNUNG: drive_sync an, aber $RCLONE_CONFIG fehlt — Spiegel bleibt aus."
  fi
fi

# --- Einmalige Wiederherstellung -----------------------------------------------
# Liegt /config/restore/md vor und gibt es noch keine Datenbank, wird aus der
# Drive-Sicherung geseedet. Danach wird der Ordner umbenannt, damit ein Neustart
# nicht erneut seedet.
RESTORE=/config/restore
if [ -d "$RESTORE/md" ] && [ ! -f "$RECIPE_DB_PATH" ]; then
  log "Wiederherstellung aus $RESTORE …"
  if [ -d "$RESTORE/assets" ]; then cp -rn "$RESTORE/assets/." "$ROOT/assets/"; fi
  args=(--from-local "$RESTORE/md" --db "$RECIPE_DB_PATH")
  if [ -f "$RESTORE/md-lsjson.json" ]; then args+=(--created-times "$RESTORE/md-lsjson.json"); fi
  # Vor dem Start der App und ohne RECIPE_SYNC: Der Seed schreibt nie nach Drive.
  (cd /app && RECIPE_SYNC=0 node scripts/seed-from-drive.ts "${args[@]}")
  mv "$RESTORE" "${RESTORE}.erledigt-$(date +%Y%m%d-%H%M%S)"
  log "Wiederherstellung abgeschlossen."
fi

if [ -z "$HA_EXTERNAL_URL" ]; then
  log "WARNUNG: ha_external_url ist leer — die Anmeldung wird scheitern."
fi

cd /app
exec node build/index.js
