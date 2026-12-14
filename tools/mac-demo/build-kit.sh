#!/bin/bash
# Builds the Mac test kit: server + web app + GAB screen + start.command, zipped.
# Usage: tools/mac-demo/build-kit.sh <output-dir>
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${1:-$ROOT/dist}"
KIT="$(mktemp -d)/kiosque-demo"
mkdir -p "$KIT/server" "$OUT"

(cd "$ROOT/backend" && npm run build >/dev/null)
cp -r "$ROOT/backend/dist" "$ROOT/backend/package.json" "$ROOT/backend/package-lock.json" "$KIT/server/"
(cd "$KIT/server" && npm ci --omit=dev --legacy-peer-deps --ignore-scripts --no-audit --no-fund >/dev/null)
rm "$KIT/server/package-lock.json"

(cd "$ROOT/app" && flutter build web --no-web-resources-cdn --dart-define=API_URL=same-origin >/dev/null)
cp -r "$ROOT/app/build/web" "$KIT/web"
cp "$ROOT/tools/gab-screen/gab.html" "$KIT/web/gab.html"

cp "$ROOT/tools/mac-demo/start.command" "$KIT/start.command"
cp "$ROOT/tools/mac-demo/README.txt" "$KIT/README.txt"
chmod +x "$KIT/start.command"
(cd "$(dirname "$KIT")" && rm -f "$OUT/kiosque-demo-mac.zip" && zip -qr -X "$OUT/kiosque-demo-mac.zip" kiosque-demo)
echo "$OUT/kiosque-demo-mac.zip"
