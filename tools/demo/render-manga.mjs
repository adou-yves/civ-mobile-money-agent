// Renders the manga books (docs/manga/source/book-*.html) to one PNG per page.
// node render-manga.mjs [scale] [outdir]  ->  <outdir>/<book>-page-<n>.png
import { chromium } from 'playwright-core';
import { readdirSync } from 'node:fs';
const scale = Number(process.argv[2] ?? 1);
const src = import.meta.dirname + '/../../docs/manga/source';
const out = process.argv[3] ?? import.meta.dirname + '/../../docs/manga';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] });
const page = await b.newPage({ viewport: { width: 1200, height: 1800 }, deviceScaleFactor: scale });
page.on('pageerror', (e) => console.log('ERR', e.message));
for (const f of readdirSync(src).filter((f) => /^book-.*\.html$/.test(f))) {
  const book = f.slice(5, -5);
  await page.goto(`file://${src}/${f}`); await page.waitForTimeout(1500);
  const n = await page.locator('.page').count();
  for (let i = 1; i <= n; i++) await page.locator(`#p${i}`).screenshot({ path: `${out}/${book}-page-${i}.png` });
  console.log(book, n, 'pages');
}
await b.close();
