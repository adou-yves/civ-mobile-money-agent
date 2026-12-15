// GAB-only edition (API with EDITION=gab): head-office console, then a customer alone at the GAB.
// DEMO_URL=http://localhost:3100/ node gab-edition.mjs
import { open, login, fill, stepper, shot } from './lib.mjs';
const { browser, page } = await open(390, 844);
const step = stepper(page);
const tab = async (name) => { await page.getByRole('tab', { name, exact: true }).click(); await page.waitForTimeout(1500); await page.mouse.move(5, 5); };
const scroll = async (dy) => { await page.mouse.move(195, 500); await page.mouse.wheel(0, dy); await page.waitForTimeout(600); await page.mouse.move(5, 5); };
const back = async () => { await page.getByRole('button', { name: 'Back' }).click(); await page.waitForTimeout(1200); };

await step('g01-login', () => login(page, '0700000001'));
await step('g02-dashboard', async () => { await page.getByRole('button', { name: 'Se connecter' }).click(); await page.waitForTimeout(2500); await page.mouse.move(5, 5); });
await step('g03-dashboard-today', () => scroll(520));
await step('g04-dashboard-watch', () => scroll(600));
await step('g05-sites', () => tab('Sites GAB'));
await step('g06-site-home', async () => {
  await page.getByRole('button', { name: /Ouvrir GAB Plateau/ }).first().click(); await page.waitForTimeout(2200); await page.mouse.move(5, 5);
});
await step('g07-site-tip', async () => {
  await page.getByRole('button', { name: /^Libre/ }).click(); await page.waitForTimeout(1200);
});
await step('g08-site-today', async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(800); await scroll(700); });
await step('g09-replenish', async () => {
  await scroll(-3000);
  await page.getByRole('button', { name: 'Charger', exact: true }).click(); await page.waitForTimeout(1200);
  await fill(page, 'Montant', '2000000');
});
await step('g10-gab-list', async () => { await back(); await back(); await tab('GAB'); });
await browser.close();

// The customer, alone at the machine.
const g = await open(620, 700).catch(() => null);
const base = process.env.DEMO_URL ?? 'http://localhost:3100/';
const p = g.page;
const s = (name) => shot(p, name).then(() => console.log('ok', name));
await p.goto(base + 'gab.html'); await p.waitForTimeout(1200); await s('g20-gab-home');
await p.click('text=Retrait mobile money'); await p.waitForTimeout(400);
await p.click('text=MTN MoMo'); await p.waitForTimeout(300);
await p.fill('#who', '0102030405'); await p.fill('#amount', '250000');
await p.click('text=Continuer'); await p.waitForTimeout(900); await s('g21-gab-id-needed');
await p.selectOption('#idType', 'CNI'); await p.fill('#idNumber', 'CI004512378');
await p.click('text=Continuer'); await p.waitForTimeout(1200); await s('g22-gab-approve');
await p.waitForSelector('text=Prenez vos billets', { timeout: 30000 }); await p.waitForTimeout(400); await s('g23-gab-take-notes');
await p.click('text=Terminer'); await p.waitForTimeout(500);
await p.click('text=Dépôt mobile money'); await p.waitForTimeout(400);
await p.click('text=Wave'); await p.fill('#who', 'tel:+2250707070707');
await p.click('text=Continuer'); await p.waitForTimeout(1200);
for (const n of [10000, 10000, 5000, 2000]) { await p.click(`text=+ ${n / 1000} 000`); await p.waitForTimeout(150); }
await s('g24-gab-deposit');
await p.click('text=Terminer le dépôt'); await p.waitForTimeout(1500); await s('g25-gab-deposit-done');
await g.browser.close();
