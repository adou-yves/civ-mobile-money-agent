import { open, shot, login, fill, dump } from './lib.mjs';
const { browser, page } = await open(420, 860);
const step = async (name, fn) => { try { await fn(); await page.waitForTimeout(900); await shot(page, name); console.log('ok', name); } catch (e) { console.log('FAIL', name, e.message.split('\n')[0]); console.log(await dump(page)); } };
await step('01-login', () => login(page, '0700000101'));
await step('02-agent-home', async () => { await page.getByRole('button', { name: 'Se connecter' }).click(); await page.waitForTimeout(2000); });
await step('03-record-id-required', async () => {
  await page.getByRole('button', { name: 'Nouvelle opération' }).click(); await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Retrait' }).first().click();
  await fill(page, 'Montant', '150000');
  await fill(page, 'Téléphone du client', '0707123456');
});
await step('04-record-filled', async () => {
  await page.getByRole('textbox', { name: 'Montant' }).click();
  await page.keyboard.press('Control+A'); await page.keyboard.type('45000', { delay: 40 });
});
await step('05-after-record', async () => { await page.getByRole('button', { name: 'Enregistrer' }).click(); await page.waitForTimeout(1500); });
const api = async (path, token, body) => (await fetch('http://localhost:3000/v1' + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body && JSON.stringify(body) })).json();
const { token, user } = await api('/auth/login', null, { phone: '0700000101', pin: '1234' });
const { balances } = await api(`/kiosks/${user.kioskIds[0]}/summary`, token);
await step('06-reconcile', async () => {
  await page.getByRole('button', { name: 'Clôture du jour' }).click(); await page.waitForTimeout(800);
  await fill(page, 'Caisse (espèces)', String(balances.CASH - 500));
  await fill(page, 'Orange Money', String(balances.FLOAT_ORANGE));
  await page.getByRole('button', { name: 'Comparer' }).click(); await page.waitForTimeout(1500);
  await page.mouse.wheel(0, 600);
});
await browser.close();
