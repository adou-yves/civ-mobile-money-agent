import { chromium } from 'playwright-core';
export async function open(w, h) {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: 'fr-FR' });
  await page.goto('http://localhost:8080/');
  await page.waitForTimeout(5000);
  await page.evaluate(() => document.querySelector('flt-semantics-placeholder')?.click());
  await page.waitForTimeout(800);
  return { browser, page };
}
export const shot = (page, name) => page.screenshot({ path: `/tmp/demo/shots/${name}.png` });
export async function login(page, phone) {
  await fill(page, 'Numéro de téléphone', phone);
  await fill(page, 'Code PIN', '1234');
}

export async function fill(page, name, text) {
  await page.getByRole('textbox', { name }).click();
  await page.waitForTimeout(300);
  await page.keyboard.type(text, { delay: 40 });
  await page.waitForTimeout(200);
}
export async function dump(page) {
  return page.evaluate(() => [...document.querySelectorAll('flt-semantics[role], flt-semantics [aria-label], input')].map(e => `${e.tagName}|${e.getAttribute('role')}|${e.getAttribute('aria-label') ?? (e.textContent||'').slice(0,50)}`).join('\n'));
}
