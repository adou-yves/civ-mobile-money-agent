// A counter agent's day at Plateau, where the ABM takes and pays the notes:
// home, deposit and withdrawal with a code, the machine, a broken machine at Adjamé, day close.
// Run the API with ABM_SIM_SECONDS=3 ABM_SIM_CUSTOMER_SECONDS=12 so demo customers use their codes.
import { open, login, fill, stepper, api, dump, PIN } from './lib.mjs';
const { browser, page } = await open(420, 860);
const step = stepper(page);
const scroll = async (dy) => { await page.mouse.move(210, 600); await page.mouse.wheel(0, dy); await page.waitForTimeout(500); };
const top = () => scroll(-5000);
const back = async () => { await page.getByRole('button', { name: 'Back' }).click(); await page.waitForTimeout(1500); };
const waitFor = async (re, ms = 30000) => {
  for (let t = 0; t < ms; t += 1000) {
    const text = await page.evaluate(() =>
      [...document.querySelectorAll('flt-semantics, input')].map((e) => `${e.getAttribute('aria-label') ?? ''} ${e.textContent ?? ''}`).join(' '));
    if (re.test(text)) return;
    await page.waitForTimeout(1000);
  }
  throw new Error(`timeout waiting for ${re}`);
};
await step('01-login', () => login(page, '0700000101'));
await step('02-agent-home', async () => { await page.getByRole('button', { name: 'Se connecter' }).click(); await page.waitForTimeout(2500); await page.mouse.move(5, 5); });
await step('03-agent-accounts', () => scroll(640));
await step('04-agent-today', () => scroll(620));
// Deposit: the customer puts the notes in the machine.
await step('05-deposit-form', async () => {
  await top();
  await page.getByRole('button', { name: 'Dépôt', exact: true }).click(); await page.waitForTimeout(900);
  await page.getByRole('checkbox', { name: 'Orange Money' }).click();
  await fill(page, 'Montant', '50000');
  await fill(page, 'Numéro à créditer', '0707123456');
  await page.mouse.move(5, 5);
});
await step('06-deposit-code', async () => { await page.getByRole('button', { name: /^Générer le code/ }).click(); await page.waitForTimeout(1800); });
await step('07-deposit-to-send', async () => {
  await waitFor(/Le GAB a reçu/);
  await fill(page, 'Le GAB a reçu', 'CI2612141905');
  await page.mouse.move(5, 5);
});
await step('08-deposit-done', async () => { await page.getByRole('button', { name: 'J’ai envoyé la monnaie' }).click(); await page.waitForTimeout(1500); });
// Withdrawal: the customer has sent the e-money; the machine pays the notes.
await step('09-withdrawal-form', async () => {
  await back();
  await page.getByRole('button', { name: 'Retrait', exact: true }).click(); await page.waitForTimeout(900);
  await page.getByRole('checkbox', { name: 'MTN MoMo' }).click();
  await fill(page, 'Montant', '30000');
  await fill(page, 'Téléphone du client', '0505123456');
  await fill(page, 'Référence du SMS reçu', 'MP261214.1907.A1234');
  await page.mouse.move(5, 5);
});
await step('10-withdrawal-code', async () => { await page.getByRole('button', { name: /^Générer le code/ }).click(); await page.waitForTimeout(1800); });
await step('11-withdrawal-done', async () => { await waitFor(/Opération terminée/); await scroll(400); });
await step('12-agent-machine', async () => {
  await back(); await top();
  await page.getByRole('button', { name: /GAB-PLA-0001/ }).first().click(); await page.waitForTimeout(1500);
});
await step('13-agent-machine-today', () => scroll(420));
// Counter cash is blocked while the machine can serve.
await step('14-counter-blocked', async () => {
  await page.getByRole('button', { name: 'Back' }).click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(1500); await top();
  await page.getByRole('button', { name: 'Autre', exact: true }).click(); await page.waitForTimeout(900);
  await page.waitForTimeout(500);
  await page.mouse.move(5, 5);
});
const { token, user } = await api('/auth/login', null, { phone: '0700000101', pin: PIN });
const { balances } = await api(`/kiosks/${user.kioskIds[0]}/summary`, token);
await step('15-reconcile', async () => {
  await back(); await top();
  await page.getByRole('button', { name: 'Clôture' }).click(); await page.waitForTimeout(900);
  await fill(page, 'Espèces en caisse', String(balances.CASH));
  await fill(page, 'Orange Money', String(balances.FLOAT_ORANGE));
  await fill(page, 'Cash dans le GAB', String(balances.MACHINE_ABM));
  await page.mouse.move(5, 5);
});
await step('16-reconcile-result', async () => {
  await page.getByRole('button', { name: 'Comparer' }).click(); await page.waitForTimeout(1800);
  await scroll(1500);
});
// Adjamé: the machine is broken, so the agent serves at the counter.
await step('17-fallback-home', async () => {
  await back();
  await page.getByRole('button', { name: 'Menu' }).click(); await page.waitForTimeout(600);
  await page.getByRole('menuitem', { name: 'Déconnexion' }).click(); await page.waitForTimeout(1500);
  await login(page, '0700000102');
  await page.getByRole('button', { name: 'Se connecter' }).click(); await page.waitForTimeout(2500); await page.mouse.move(5, 5);
});
await step('18-fallback-counter', async () => {
  await page.getByRole('button', { name: 'Retrait', exact: true }).click(); await page.waitForTimeout(900);
  await page.getByRole('button', { name: 'Wave' }).click();
  await fill(page, 'Montant', '20000');
  await fill(page, 'Téléphone du client', '0101123456');
  await page.mouse.move(5, 5);
});
await browser.close();
