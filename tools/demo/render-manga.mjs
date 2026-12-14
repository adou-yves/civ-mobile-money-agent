import { chromium } from 'playwright-core';
const scale = Number(process.argv[2] ?? 1);
const out = process.argv[3] ?? import.meta.dirname + '/../../docs/manga';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] });
const page = await b.newPage({ viewport: { width: 1200, height: 1800 }, deviceScaleFactor: scale });
page.on('pageerror', (e) => console.log('ERR', e.message));
await page.goto('file://' + import.meta.dirname + '/../../docs/manga/source/manga.html'); await page.waitForTimeout(1500);
for (let i = 1; i <= 5; i++) await page.locator(`#p${i}`).screenshot({ path: `${out}/page-${i}.png` });
await b.close();
