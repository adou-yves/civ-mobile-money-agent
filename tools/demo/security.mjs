// Lockout after 5 wrong PINs, head office unlock with a temporary PIN, forced PIN change.
import { open, login, fill, stepper, api, PIN, shot } from './lib.mjs';
const phone = '0700000103'; // Fatou Traoré, Yopougon
for (let i = 0; i < 5; i++) await api('/auth/login', null, { phone, pin: '000000' });

let { browser, page } = await open(420, 860);
let step = stepper(page);
await step('30-locked', async () => { await login(page, phone); await page.getByRole('button', { name: 'Se connecter' }).click(); await page.waitForTimeout(1500); });
await browser.close();

({ browser, page } = await open(1280, 860));
step = stepper(page);
await login(page, '0700000001');
await page.getByRole('button', { name: 'Se connecter' }).click(); await page.waitForTimeout(2500);
await step('31-staff-locked', async () => { await page.getByRole('tab', { name: 'Équipe' }).click(); await page.waitForTimeout(1500); });
await step('32-reset-pin', async () => {
  await page.getByRole('button', { name: 'Actions' }).nth(2).click(); await page.waitForTimeout(600);
  await page.getByRole('menuitem', { name: /PIN provisoire/ }).click(); await page.waitForTimeout(600);
  await fill(page, 'PIN provisoire (6 chiffres)', '730518');
});
await page.getByRole('button', { name: 'Valider' }).click(); await page.waitForTimeout(1500);
await browser.close();

({ browser, page } = await open(420, 860));
step = stepper(page);
await login(page, phone, '730518');
await step('33-change-pin', async () => { await page.getByRole('button', { name: 'Se connecter' }).click(); await page.waitForTimeout(2000); });
await step('34-change-pin-weak', async () => {
  await fill(page, 'Code provisoire', '730518');
  await fill(page, 'Nouveau code', '123456');
  await fill(page, 'Confirmer le nouveau code', '123456');
  await page.getByRole('button', { name: 'Enregistrer mon code' }).click(); await page.waitForTimeout(800);
});
await step('35-after-change', async () => {
  await fill(page, 'Nouveau code', '940263');
  await fill(page, 'Confirmer le nouveau code', '940263');
  await page.getByRole('button', { name: 'Enregistrer mon code' }).click(); await page.waitForTimeout(2000);
});
await browser.close();
