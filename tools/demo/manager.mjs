import { open, shot, login, fill, dump } from './lib.mjs';
const who = process.argv[2] ?? 'admin';
const { browser, page } = await open(1280, 860);
const step = async (name, fn) => { try { await fn(); await page.waitForTimeout(1000); await shot(page, name); console.log('ok', name); } catch (e) { console.log('FAIL', name, e.message.split('\n')[0]); console.log(await dump(page)); } };
if (who === 'supervisor') {
  await login(page, '0700000002');
  await step('20-supervisor-dashboard', async () => { await page.getByRole('button', { name: 'Se connecter' }).click(); await page.waitForTimeout(2500); });
  await step('21-supervisor-points', async () => { await page.getByRole('tab', { name: 'Points de vente' }).click(); await page.waitForTimeout(1500); });
} else {
  await login(page, '0700000001');
  await step('10-dashboard', async () => { await page.getByRole('button', { name: 'Se connecter' }).click(); await page.waitForTimeout(2500); });
  await step('11-dashboard-tables', async () => { await page.mouse.move(640, 500); await page.mouse.wheel(0, 700); });
  await step('12-points', async () => { await page.getByRole('tab', { name: 'Points de vente' }).click(); await page.waitForTimeout(1500); });
  await step('13-transfer-form', async () => {
    await page.getByRole('tab', { name: 'Transferts' }).click(); await page.waitForTimeout(1000);
    await page.getByRole('button', { name: 'Nouveau transfert' }).click(); await page.waitForTimeout(800);
    await page.getByRole('button', { name: /Depuis/ }).click(); await page.waitForTimeout(500);
    await page.getByRole('menuitem', { name: /ABJ-ADJ-01/ }).last().click(); await page.waitForTimeout(500);
    await page.getByRole('button', { name: /Vers/ }).click(); await page.waitForTimeout(500);
    await page.getByRole('menuitem', { name: /SPE-POR-01/ }).last().click(); await page.waitForTimeout(500);
    await page.getByRole('button', { name: /Compte/ }).click(); await page.waitForTimeout(500);
    await page.getByRole('menuitem', { name: 'Orange Money' }).last().click(); await page.waitForTimeout(500);
    await fill(page, 'Montant', '150000');
    await fill(page, 'Motif (facultatif)', 'Réappro float San-Pédro');
  });
  await step('14-transfers', async () => { await page.getByRole('button', { name: 'Transférer' }).click(); await page.waitForTimeout(1500); });
  await step('15-dashboard-after-transfer', async () => { await page.getByRole('tab', { name: 'Tableau de bord' }).click(); await page.getByRole('button', { name: 'Actualiser' }).click(); await page.waitForTimeout(2000); });
  await step('16-staff', async () => { await page.getByRole('tab', { name: 'Équipe' }).click(); await page.waitForTimeout(1500); });
  await step('17-new-agent', async () => {
    await page.getByRole('button', { name: 'Ajouter' }).click(); await page.waitForTimeout(800);
    await fill(page, 'Nom complet', 'Ibrahim Soro');
    await fill(page, 'Téléphone (10 chiffres)', '0700000106');
    await fill(page, 'PIN provisoire (4 à 6 chiffres)', '5678');
    await page.getByRole('button', { name: /Point de vente/ }).click(); await page.waitForTimeout(500);
    await page.getByRole('menuitem', { name: /BKE-COM-01/ }).last().click(); await page.waitForTimeout(500);
  });
  await step('18-staff-after', async () => { await page.getByRole('button', { name: 'Créer' }).click(); await page.waitForTimeout(1500); });
  await step('19-point-detail', async () => {
    await page.getByRole('tab', { name: 'Points de vente' }).click(); await page.waitForTimeout(1500);
    await page.getByRole('group', { name: /SPE-POR-01/ }).first().click(); await page.waitForTimeout(2000);
  });
}
await browser.close();
