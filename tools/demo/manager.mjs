import { open, login, fill, stepper } from './lib.mjs';
const { browser, page } = await open(1280, 860);
const step = stepper(page);
const tab = async (name) => { await page.getByRole('tab', { name }).click(); await page.waitForTimeout(1500); };
await login(page, '0700000001');
await step('10-dashboard', async () => { await page.getByRole('button', { name: 'Se connecter' }).click(); await page.waitForTimeout(2500); });
await step('11-dashboard-tables', async () => { await page.mouse.move(640, 500); await page.mouse.wheel(0, 900); });
await step('12-points', () => tab('Points de vente'));
await step('13-edit-point', async () => {
  await page.getByRole('button', { name: 'Modifier le point' }).last().click(); await page.waitForTimeout(800);
  await fill(page, 'Nom', 'Yopougon Siporex Annexe');
});
await step('14-close-point', async () => {
  await page.getByRole('switch', { name: /Point ouvert/ }).click().catch(() => page.getByText('Point ouvert').click());
});
await step('15-points-after-edit', async () => {
  await page.getByRole('button', { name: 'Enregistrer' }).click(); await page.waitForTimeout(1500);
  await page.mouse.move(640, 500); await page.mouse.wheel(0, 1500);
});
await step('16-transfer-form', async () => {
  await tab('Transferts');
  await page.getByRole('button', { name: 'Nouveau transfert' }).click(); await page.waitForTimeout(800);
  await page.getByRole('button', { name: /Depuis/ }).click(); await page.waitForTimeout(500);
  await page.getByRole('menuitem', { name: /ABJ-ADJ-01/ }).last().click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: /Vers/ }).click(); await page.waitForTimeout(500);
  await page.getByRole('menuitem', { name: /ABJ-COC-01/ }).last().click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: /Compte/ }).click(); await page.waitForTimeout(500);
  await page.getByRole('menuitem', { name: 'Cash dans le GAB' }).last().click(); await page.waitForTimeout(500);
  await fill(page, 'Montant', '300000');
  await fill(page, 'Motif (facultatif)', 'Réappro GAB Cocody');
});
await step('17-transfers', async () => { await page.getByRole('button', { name: 'Transférer' }).click(); await page.waitForTimeout(1500); });
await step('18-staff', () => tab('Équipe'));
await step('19-new-agent', async () => {
  await page.getByRole('button', { name: 'Ajouter' }).click(); await page.waitForTimeout(800);
  await fill(page, 'Nom complet', 'Ibrahim Soro');
  await fill(page, 'Téléphone (10 chiffres)', '0700000106');
  await fill(page, 'PIN provisoire (6 chiffres)', '851936');
  await page.getByRole('button', { name: /Point de vente/ }).click(); await page.waitForTimeout(500);
  await page.getByRole('menuitem', { name: /ABJ-COC-01/ }).last().click(); await page.waitForTimeout(500);
});
await step('20-staff-after', async () => { await page.getByRole('button', { name: 'Créer' }).click(); await page.waitForTimeout(1500); });
await step('21-settings', () => tab('Réglages'));
await step('22-platforms', async () => { await page.getByRole('button', { name: /Plateformes/ }).click(); await page.waitForTimeout(1200); });
await step('23-new-platform', async () => {
  await page.getByRole('button', { name: 'Ajouter' }).click(); await page.waitForTimeout(800);
  await page.getByRole('button', { name: /GAB \/ ABM/ }).last().click().catch(() => {});
  await fill(page, 'Code (ex. DJAMO)', 'GABSGBCI');
  await fill(page, 'Nom affiché', 'GAB partenaire');
});
await step('24-journal', async () => {
  await page.getByRole('button', { name: 'Annuler' }).click(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Back' }).click().catch(() => page.keyboard.press('Escape'));
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /Journal de sécurité/ }).click(); await page.waitForTimeout(1500);
});
await browser.close();
