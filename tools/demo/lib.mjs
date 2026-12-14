import { chromium } from 'playwright-core';
export const PIN = '582417';
export async function open(w, h) {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1, locale: 'fr-FR' });
  await page.goto(process.env.DEMO_URL ?? 'http://localhost:8080/');
  await page.waitForTimeout(5000);
  await page.evaluate(() => document.querySelector('flt-semantics-placeholder')?.click());
  await page.waitForTimeout(800);
  return { browser, page };
}
export const shot = (page, name) => page.screenshot({ path: `/tmp/demo/shots/${name}.png` });
export async function login(page, phone, pin = PIN) {
  await fill(page, 'Numéro de téléphone', phone);
  await fill(page, 'Code PIN', pin);
}
export async function fill(page, name, text) {
  const exact = page.getByRole('textbox', { name, exact: true });
  // A field showing a hint ("0") can carry it in its accessible name.
  await (await exact.count() ? exact : page.getByRole('textbox', { name: new RegExp('^' + name) }).first()).click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+A');
  await page.keyboard.type(text, { delay: 40 });
  await page.waitForTimeout(200);
}
export async function dump(page) {
  return page.evaluate(() => [...document.querySelectorAll('flt-semantics[role], flt-semantics [aria-label], input')].map(e => `${e.tagName}|${e.getAttribute('role')}|${e.getAttribute('aria-label') ?? (e.textContent||'').slice(0,50)}`).join('\n'));
}
export function stepper(page) {
  return async (name, fn) => {
    try { await fn(); await page.waitForTimeout(900); await shot(page, name); console.log('ok', name); }
    catch (e) { console.log('FAIL', name, e.message.split('\n')[0]); console.log(await dump(page)); }
  };
}
export const api = async (path, token, body, method) =>
  (await fetch('http://localhost:3000/v1' + path, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: body && JSON.stringify(body),
  })).json();
