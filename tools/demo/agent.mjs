import { open, login, fill, stepper, api, PIN } from './lib.mjs';
const { browser, page } = await open(420, 860);
const step = stepper(page);
await step('01-login', () => login(page, '0700000101'));
await step('02-agent-home', async () => { await page.getByRole('button', { name: 'Se connecter' }).click(); await page.waitForTimeout(2000); });
await step('03-record-id-required', async () => {
  await page.getByRole('button', { name: 'Nouvelle opération' }).click(); await page.waitForTimeout(800);
  await page.getByRole('checkbox', { name: /Orange Money/ }).click().catch(() => page.getByText('Orange Money').click());
  await page.getByRole('checkbox', { name: 'Retrait' }).click().catch(() => page.getByText('Retrait', { exact: true }).click());
  await fill(page, 'Montant', '150000');
  await fill(page, 'Téléphone du client', '0707123456');
});
await step('04-record-filled', async () => { await fill(page, 'Montant', '45000'); });
await step('05-after-record', async () => { await page.getByRole('button', { name: 'Enregistrer' }).click(); await page.waitForTimeout(1500); });
await step('06-record-abm', async () => {
  await page.getByRole('button', { name: 'Nouvelle opération' }).click(); await page.waitForTimeout(800);
  await page.getByRole('checkbox', { name: /GAB \/ ABM/ }).click();
  await page.waitForTimeout(400);
  await fill(page, 'Montant', '300000');
});
await step('07-after-abm', async () => { await page.getByRole('button', { name: 'Enregistrer' }).click(); await page.waitForTimeout(1500); });
const { token, user } = await api('/auth/login', null, { phone: '0700000101', pin: PIN });
const { balances } = await api(`/kiosks/${user.kioskIds[0]}/summary`, token);
await step('08-reconcile', async () => {
  await page.getByRole('button', { name: 'Clôture du jour' }).click(); await page.waitForTimeout(800);
  await fill(page, 'Espèces en caisse', String(balances.CASH - 500));
  await fill(page, 'Orange Money', String(balances.FLOAT_ORANGE));
  await fill(page, 'Cash dans le GAB', String(balances.MACHINE_ABM));
  await page.getByRole('button', { name: 'Comparer' }).click(); await page.waitForTimeout(1500);
  await page.mouse.move(210, 500); await page.mouse.wheel(0, 1200);
});
await browser.close();
