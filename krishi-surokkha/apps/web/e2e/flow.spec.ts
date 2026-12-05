import { expect, test } from '@playwright/test';
import { login } from './helpers';

// UI path of the Lokkhi story's core: a farmer reports a problem from the portal,
// and the area officer finds it in the clinic queue and opens it.
test('farmer report reaches the officer clinic queue', async ({ browser }) => {
  const text = `ধানের পাতায় বাদামি দাগ ${Date.now()}`;

  const farmer = await (await browser.newContext()).newPage();
  await login(farmer, 'farmer');
  await farmer.goto('/farmer/report');
  await farmer.getByLabel('কী হয়েছে?').fill(text);
  await farmer.getByRole('button', { name: 'পাঠান' }).click();
  await expect(farmer.getByText(/KC-\d{5}/).first()).toBeVisible();

  const officer = await (await browser.newContext()).newPage();
  await login(officer, 'officer.salma');
  await officer.goto('/clinic');
  const row = officer.getByText(text);
  await expect(row).toBeVisible();
  await row.click();
  await expect(officer).toHaveURL(/\/clinic\/\d+/);
  await expect(officer.getByText(text)).toBeVisible();
});
