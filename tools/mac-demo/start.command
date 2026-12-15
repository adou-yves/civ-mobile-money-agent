#!/bin/bash
# Kiosque Express: local demo. Double-click (or run ./start.command in Terminal).
# Starts the demo server with a fictional company and opens the app and the GAB screen.
cd "$(dirname "$0")" || exit 1
PORT="${PORT:-3000}"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is missing. Install the LTS version from https://nodejs.org, then run this again."
  read -r -p "Press Enter to close." _; exit 1
fi
MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$MAJOR" -lt 22 ]; then
  echo "Node.js $(node -v) is too old: version 22 or newer is needed (https://nodejs.org)."
  read -r -p "Press Enter to close." _; exit 1
fi
if lsof -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $PORT is busy (an earlier demo still running?). Close it, or run: PORT=3100 ./start.command"
  read -r -p "Press Enter to close." _; exit 1
fi

# Edition baked in by build-kit.sh: agents (points with agents, one GAB each, no cash at the
# counter) or gab (the company operates only through GABs; head office and machines only).
export EDITION="${EDITION:-agents}"
export DEMO_SEED=true            # fictional company, 5 sites in Abidjan, one GAB each
export WEB_DIR="$PWD/web"        # the app, served by the same local server
export PORT
export ABM_SIM_SECONDS=8         # simulated machines report every 8 s
export ABM_SIM_CUSTOMER_SECONDS=120   # if nobody uses an agent's code on the GAB screen, a demo customer does after 2 min
export WALLET_SIM_APPROVE_SECONDS=8   # simulated customers approve QR / phone payments after 8 s

echo "Starting the demo on http://localhost:$PORT ... (close this window or press Ctrl+C to stop)"
node server/dist/main.js &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT INT TERM
for _ in $(seq 1 30); do
  curl -s "http://localhost:$PORT/health" >/dev/null 2>&1 && break
  sleep 0.5
done
open "http://localhost:$PORT/" 2>/dev/null
sleep 1
open "http://localhost:$PORT/gab.html" 2>/dev/null
echo
echo "App:        http://localhost:$PORT/"
echo "GAB screen: http://localhost:$PORT/gab.html"
if [ "$EDITION" = gab ]; then
  echo "Edition: GAB only. Head office 0700000001, PIN 582417. Customers use the GAB screen alone."
else
  echo "Edition: agents + GAB, no cash at the counter. PIN 582417 (agent Plateau 0700000101, head office 0700000001)"
fi
wait $SERVER
