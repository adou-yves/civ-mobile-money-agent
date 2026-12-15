# Demo screenshots

Regenerates `docs/screenshots/` by driving the web build with Playwright.

```bash
# 1. API with the fictional demo company
cd backend && npm run build && DEMO_SEED=true ABM_SIM_SECONDS=8 ABM_SIM_CUSTOMER_SECONDS=12 CORS_ORIGIN=http://localhost:8080 node dist/main.js &
# 2. Web build served on :8080 (no CDN, so it runs offline)
cd app && flutter build web --no-web-resources-cdn --dart-define=API_URL=http://localhost:3000
cd build/web && python3 -m http.server 8080 &
# 3. Screenshots (needs Google Chrome at /usr/bin/google-chrome)
cd tools/demo && npm install && mkdir -p /tmp/demo/shots
node agent.mjs && node security.mjs && node manager.mjs
# GAB-only edition: a second API with EDITION=gab DEMO_SEED=true PORT=3100 WEB_DIR=../app/build/web
# (web built with API_URL=same-origin, gab.html copied into build/web), then:
DEMO_URL=http://localhost:3100/ node gab-edition.mjs
# Optional: one machine over signed HTTP, like real hardware (API with ABM_SIMULATOR=false)
node ../abm-sim/sim.mjs GAB-PLA-0001 demo-key-GAB-PLA-0001
```
