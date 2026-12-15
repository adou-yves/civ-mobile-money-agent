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
// The machine counts the notes; the e-money goes to the customer's wallet automatically.
await step('07-deposit-at-machine', async () => { await page.waitForTimeout(4000); });
await step('08-deposit-done', async () => { await waitFor(/Opération terminée/); await page.waitForTimeout(800); });
// Withdrawal: the customer has sent the e-money; the machine pays the notes.
await step('09-withdrawal-form', async () => {
  await back();
  await page.getByRole('button', { name: 'Retrait', exact: true }).click(); await page.waitForTimeout(900);
  await page.getByRole('checkbox', { name: 'MTN MoMo' }).click();
  await fill(page, 'Montant', '30000');
  await fill(page, 'Téléphone du client', '0505123456');
  await page.getByRole('checkbox', { name: /Déjà envoyé/ }).click(); await page.waitForTimeout(400);
  await fill(page, 'Référence du SMS reçu', 'MP261214.1907.A1234');
  await page.mouse.move(5, 5);
});
await step('10-withdrawal-code', async () => { await page.getByRole('button', { name: /^Générer le code/ }).click(); await page.waitForTimeout(1800); });
await step('11-withdrawal-done', async () => { await waitFor(/Opération terminée/); await scroll(400); });
// Withdrawal paid by QR: the Wave customer scans the QR on the agent's screen.
await step('11a-withdrawal-qr-form', async () => {
  await back();
  await page.getByRole('button', { name: 'Retrait', exact: true }).click(); await page.waitForTimeout(900);
  await page.getByRole('checkbox', { name: 'Wave' }).click();
  await fill(page, 'Montant', '20000');
  await page.getByRole('button', { name: 'Scanner le QR du client' }).click(); await page.waitForTimeout(1500);
});
await step('11b-scan-customer-qr', async () => {
  await fill(page, 'Le client ouvre son application', 'tel:+2250102030405');
  await page.getByRole('button', { name: 'Utiliser' }).click(); await page.waitForTimeout(900);
  await page.mouse.move(5, 5);
});
await step('11c-withdrawal-qr', async () => { await page.getByRole('button', { name: /^Demander le paiement/ }).click(); await page.waitForTimeout(1800); });
await step('11d-withdrawal-qr-paid', async () => { await waitFor(/CODE À SAISIR/); await page.waitForTimeout(500); });
// Withdrawal paid by SMS code: the Orange customer reads the code they received.
await step('11e-withdrawal-otp', async () => {
  await back();
  await page.getByRole('button', { name: 'Retrait', exact: true }).click(); await page.waitForTimeout(900);
  await page.getByRole('checkbox', { name: 'Orange Money' }).click();
  await fill(page, 'Montant', '15000');
  await fill(page, 'Téléphone du client', '0707654321');
  await page.getByRole('button', { name: /^Demander le paiement/ }).click(); await page.waitForTimeout(1800);
  await waitFor(/Démo : le client a reçu/);
  const label = await page.evaluate(() =>
    [...document.querySelectorAll('flt-semantics, input')].map((e) => `${e.getAttribute('aria-label') ?? ''} ${e.textContent ?? ''}`).join(' '));
  const otp = label.match(/le client a reçu (\d{6})/)[1];
  await fill(page, 'Code envoyé par SMS', otp);
  await page.mouse.move(5, 5);
});
await step('11f-withdrawal-otp-paid', async () => { await page.getByRole('button', { name: 'Valider le code' }).click(); await waitFor(/CODE À SAISIR/); });
await step('12-agent-machine', async () => {
  await back(); await top();
  await page.getByRole('button', { name: /GAB-PLA-0001/ }).first().click(); await page.waitForTimeout(1500);
});
await step('13-agent-machine-today', () => scroll(420));
// No cash at the counter: "Autre" offers no deposit, withdrawal or machine loading.
await step('14-no-counter-cash', async () => {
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
  await page.getByRole('button', { name: 'Clôture', exact: true }).click(); await page.waitForTimeout(900);
  if (balances.CASH) await fill(page, 'Espèces en caisse', String(balances.CASH));
  await fill(page, 'Orange Money', String(balances.FLOAT_ORANGE));
  await fill(page, 'Cash dans le GAB', String(balances.MACHINE_ABM));
  await page.mouse.move(5, 5);
});
await step('16-reconcile-result', async () => {
  await page.getByRole('button', { name: 'Comparer' }).click(); await page.waitForTimeout(1800);
  await scroll(1500);
});
// Adjamé: the GAB is broken. No counter cash: the app lists the nearest working GABs.
await step('17-gab-down-home', async () => {
  await back();
  await page.getByRole('button', { name: 'Menu' }).click(); await page.waitForTimeout(600);
  await page.getByRole('menuitem', { name: 'Déconnexion' }).click(); await page.waitForTimeout(1500);
  await login(page, '0700000102');
  await page.getByRole('button', { name: 'Se connecter' }).click(); await page.waitForTimeout(2500);
  await scroll(330); await page.mouse.move(5, 5);
});
await step('18-gab-down-nearest', async () => {
  await top();
  await page.getByRole('button', { name: 'Retrait', exact: true }).click(); await page.waitForTimeout(1200);
  await page.mouse.move(5, 5);
});
await step('19-tip-zero-cash', async () => {
  await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  await page.getByRole('button', { name: /^Zéro/ }).click(); await page.waitForTimeout(1200);
  await page.mouse.move(5, 5);
});
await browser.close();
