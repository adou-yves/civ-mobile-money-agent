// Head office: home, points (edit, close), ABMs (status, commands, connect), transfers, staff, settings.
import { open, login, fill, stepper } from './lib.mjs';
const { browser, page } = await open(1280, 860);
const step = stepper(page);
const tab = async (name) => { await page.getByRole('tab', { name }).click(); await page.waitForTimeout(1500); await page.mouse.move(5, 5); };
const scroll = async (dy) => { await page.mouse.move(640, 500); await page.mouse.wheel(0, dy); await page.waitForTimeout(500); await page.mouse.move(5, 5); };
await login(page, '0700000001');
await step('20-dashboard', async () => { await page.getByRole('button', { name: 'Se connecter' }).click(); await page.waitForTimeout(2500); await page.mouse.move(5, 5); });
await step('21-dashboard-watch', () => scroll(560));
await step('22-dashboard-breakdown', () => scroll(700));
await step('23-points', () => tab('Points de vente'));
await step('24-edit-point', async () => {
  await page.getByRole('button', { name: 'Modifier le point' }).last().click(); await page.waitForTimeout(800);
  await fill(page, 'Nom', 'Yopougon Siporex Annexe');
});
await step('25-close-point', async () => {
  await page.getByRole('switch', { name: /Point ouvert/ }).click().catch(() => page.getByText('Point ouvert').click());
});
await step('26-points-after-edit', async () => {
  await page.getByRole('button', { name: 'Enregistrer' }).click(); await page.waitForTimeout(1500);
  await scroll(1500);
});
await step('27-abm-list', () => tab('GAB'));
await step('28-abm-list-more', () => scroll(500));
await step('29-abm-fault', async () => {
  await page.getByRole('button', { name: /GAB-ADJ-0001/ }).first().click(); await page.waitForTimeout(1500); await page.mouse.move(5, 5);
});
await step('30-abm-history', () => scroll(900));
await step('31-abm-command', async () => {
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForTimeout(1200);
  await page.getByRole('button', { name: /GAB-COC-0001/ }).first().click(); await page.waitForTimeout(1500);
  await scroll(500);
  await page.getByRole('button', { name: 'Mettre hors service' }).click(); await page.waitForTimeout(1200);
});
await step('32-abm-register', async () => {
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Connecter un GAB' }).click(); await page.waitForTimeout(800);
  await page.getByRole('button', { name: /Point de vente/ }).click(); await page.waitForTimeout(500);
  await page.getByRole('menuitem', { name: /ABJ-TRE-01/ }).last().click(); await page.waitForTimeout(500);
  await fill(page, 'Numéro de série', 'GAB-TRE-0002');
  await fill(page, 'Modèle', 'Hyosung MX8800');
});
await step('33-abm-key', async () => { await page.getByRole('button', { name: 'Connecter', exact: true }).click(); await page.waitForTimeout(1500); });
await step('34-abm-new', async () => { await page.getByRole('button', { name: 'Terminé' }).click(); await page.waitForTimeout(1500); await scroll(2000); });
await step('35-transfer-form', async () => {
  await tab('Accueil');
  await page.getByRole('button', { name: 'Transfert' }).click(); await page.waitForTimeout(1200);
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
await step('36-transfers', async () => { await page.getByRole('button', { name: 'Transférer' }).click(); await page.waitForTimeout(1500); });
await step('37-staff', async () => { await page.getByRole('button', { name: 'Back' }).click(); await page.waitForTimeout(800); await tab('Équipe'); });
await step('38-new-agent', async () => {
  await page.getByRole('button', { name: 'Ajouter' }).click(); await page.waitForTimeout(800);
  await fill(page, 'Nom complet', 'Ibrahim Soro');
  await fill(page, 'Téléphone (10 chiffres)', '0700000106');
  await fill(page, 'PIN provisoire (6 chiffres)', '851936');
  await page.getByRole('button', { name: /Point de vente/ }).click(); await page.waitForTimeout(500);
  await page.getByRole('menuitem', { name: /ABJ-COC-01/ }).last().click(); await page.waitForTimeout(500);
});
await step('39-staff-after', async () => { await page.getByRole('button', { name: 'Créer' }).click(); await page.waitForTimeout(1500); });
await step('40-settings', () => tab('Réglages'));
await step('41-platforms', async () => { await page.getByRole('button', { name: /Plateformes/ }).click(); await page.waitForTimeout(1200); });
await step('42-journal', async () => {
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForTimeout(800);
  await page.getByRole('button', { name: /Journal de sécurité/ }).click(); await page.waitForTimeout(1500);
});
// Cocody's machine runs low: the cash-in-transit company brings notes for head office.
await step('43-replenish-form', async () => {
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForTimeout(800);
  await tab('Points de vente');
  await page.getByRole('button', { name: /Ouvrir Cocody/ }).first().click(); await page.waitForTimeout(2000);
  await page.getByRole('button', { name: 'Autre', exact: true }).click(); await page.waitForTimeout(900);
  await page.getByRole('button', { name: 'GAB / ABM' }).click(); await page.waitForTimeout(500);
  await page.getByRole('checkbox', { name: 'Approvisionnement du GAB' }).click(); await page.waitForTimeout(500);
  await fill(page, 'Montant', '1500000');
});
await step('44-after-replenish', async () => {
  await page.getByRole('button', { name: /^Enregistrer/ }).click();
  // The machine's next report shows the new notes in its cassettes.
  await page.waitForTimeout(10000);
  await page.getByRole('button', { name: /Synchronisé|Hors ligne/ }).click(); await page.waitForTimeout(2000);
});
await browser.close();
