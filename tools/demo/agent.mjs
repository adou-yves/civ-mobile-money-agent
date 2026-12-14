// A counter agent's day at Plateau: home, deposit/withdrawal, ABM load, machine status, day close.
import { open, login, fill, stepper, api, PIN } from './lib.mjs';
const { browser, page } = await open(420, 860);
const step = stepper(page);
const scroll = async (dy) => { await page.mouse.move(210, 600); await page.mouse.wheel(0, dy); await page.waitForTimeout(500); };
const top = () => scroll(-5000);
await step('01-login', () => login(page, '0700000101'));
await step('02-agent-home', async () => { await page.getByRole('button', { name: 'Se connecter' }).click(); await page.waitForTimeout(2500); await page.mouse.move(5, 5); });
await step('03-agent-accounts', () => scroll(640));
await step('04-agent-today', () => scroll(620));
await step('05-record-id-required', async () => {
  await top();
  await page.getByRole('button', { name: 'Retrait', exact: true }).click(); await page.waitForTimeout(900);
  await page.getByRole('button', { name: 'Orange Money' }).click();
  await fill(page, 'Montant', '150000');
  await fill(page, 'Téléphone du client', '0707123456');
});
await step('06-record-filled', async () => { await fill(page, 'Montant', '45000'); await page.mouse.move(5, 5); });
await step('07-after-record', async () => { await page.getByRole('button', { name: /^Enregistrer/ }).click(); await page.waitForTimeout(2000); });
await step('08-record-abm', async () => {
  await page.waitForTimeout(4500); // let the confirmation disappear
  await page.getByRole('button', { name: 'GAB', exact: true }).click(); await page.waitForTimeout(900);
  await fill(page, 'Montant', '300000');
  await page.mouse.move(5, 5);
});
await step('09-after-abm', async () => { await page.getByRole('button', { name: /^Enregistrer/ }).click(); await page.waitForTimeout(2000); });
await step('10-agent-abm', async () => {
  await page.getByRole('button', { name: /GAB-PLA-0001/ }).first().click(); await page.waitForTimeout(1500);
});
await step('11-agent-abm-history', () => scroll(700));
const { token, user } = await api('/auth/login', null, { phone: '0700000101', pin: PIN });
const { balances } = await api(`/kiosks/${user.kioskIds[0]}/summary`, token);
await step('12-reconcile', async () => {
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForTimeout(1000);
  await top();
  await page.getByRole('button', { name: 'Clôture' }).click(); await page.waitForTimeout(900);
  await fill(page, 'Espèces en caisse', String(balances.CASH - 500));
  await fill(page, 'Orange Money', String(balances.FLOAT_ORANGE));
  await fill(page, 'Cash dans le GAB', String(balances.MACHINE_ABM));
  await page.mouse.move(5, 5);
});
await step('13-reconcile-result', async () => {
  await page.getByRole('button', { name: 'Comparer' }).click(); await page.waitForTimeout(1800);
  await scroll(1500);
});
await browser.close();
