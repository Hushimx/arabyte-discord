#!/bin/sh
# Asks for your Spotify app's Client ID and Client Secret (the secret stays hidden while you paste it),
# saves them in .env, and restarts the music server so Spotify links work.
# Run it on the server from the repo folder:  sh scripts/set-spotify-keys.sh
set -e
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "No .env here. Run this from the bot's folder on the server."; exit 1; }
trap 'stty echo 2>/dev/null' EXIT INT TERM

printf "Spotify Client ID: "; read -r ID
printf "Spotify Client Secret: "; stty -echo; read -r SECRET; stty echo; echo
[ -n "$ID" ] && [ -n "$SECRET" ] || { echo "Both are required. Nothing changed."; exit 1; }

tmp=$(mktemp)
grep -v -e "^SPOTIFY_CLIENT_ID=" -e "^SPOTIFY_CLIENT_SECRET=" .env > "$tmp" || true
printf "SPOTIFY_CLIENT_ID=%s\nSPOTIFY_CLIENT_SECRET=%s\n" "$ID" "$SECRET" >> "$tmp"
cat "$tmp" > .env
rm -f "$tmp"

echo "Saved. Restarting the music server (about 15 seconds)..."
docker compose up -d nodelink
