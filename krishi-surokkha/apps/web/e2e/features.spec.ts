import { expect, test } from '@playwright/test';
import { login } from './helpers';

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }, permissions: ['microphone'] });

test('officer home links to the everyday tasks', async ({ page }) => {
  await login(page, 'officer.salma');
  await page.goto('/officer');
  const tasks = page.getByRole('navigation', { name: 'কাজ' }).getByRole('link');
  await expect(tasks).toHaveCount(12);
  await tasks.first().click();
  await expect(page).toHaveURL(/\/farmers\/new/);
});

test('farmer reports a problem by voice only and the officer can play it', async ({ browser }) => {
  const farmer = await (await browser.newContext({ permissions: ['microphone'], locale: 'bn-BD' })).newPage();
  await login(farmer, 'farmer');
  await farmer.goto('/farmer/report');
  await farmer.getByRole('button', { name: 'সমস্যাটি মুখে বলুন' }).click();
  await farmer.waitForTimeout(1500);
  await farmer.getByRole('button', { name: 'রেকর্ডিং থামান' }).or(farmer.getByRole('button', { name: /থাম/ })).first().click();
  await expect(farmer.locator('audio')).toBeVisible();
  await farmer.getByRole('button', { name: 'পাঠান' }).click();
  await farmer.waitForURL(/\/farmer\/cases\/\d+/);
  const id = farmer.url().split('/').pop();
  await expect(farmer.locator('audio')).toBeVisible();

  const officer = await (await browser.newContext()).newPage();
  await login(officer, 'officer.salma');
  await officer.goto(`/clinic/${id}`);
  const audio = officer.locator('audio');
  await expect(audio).toBeVisible();
  const res = await officer.request.get((await audio.getAttribute('src'))!);
  expect(res.headers()['content-type']).toContain('audio/');
});

test('a registration made without signal is sent when the connection returns', async ({ page, context }) => {
  await login(page, 'officer.salma');
  await page.goto('/farmers/new');
  const phone = `019${String(Date.now()).slice(-8)}`;
  const name = `পরীক্ষা কৃষক ${phone.slice(-4)}`;
  await page.getByLabel('কৃষকের নাম').or(page.locator('form input').first()).first().fill(name);
  await page.locator('input[inputmode="tel"]').fill(phone);
  // choose each level of the location picker
  const selects = page.locator('form select');
  for (let i = 0; i < 6; i++) {
    const s = selects.nth(i);
    if (!(await s.isVisible())) continue;
    const label = await s.evaluate((el) => el.closest('label')?.textContent ?? '');
    if (/ফোন|ভাষা|ফসল/.test(label)) continue;
    await expect(s.locator('option')).not.toHaveCount(1);
    if (!(await s.inputValue())) await s.selectOption({ index: 1 });
  }
  await context.setOffline(true);
  await page.getByRole('button', { name: 'নিবন্ধন করুন' }).or(page.locator('form button[type="submit"]')).first().click();
  await expect(page.getByText('এই নিবন্ধনটি', { exact: false }).or(page.getByText('নিবন্ধনটি এই ফোনে রাখা হলো', { exact: false })).first()).toBeVisible();
  await context.setOffline(false);
  await expect.poll(async () => (await (await page.request.get(`/api/farmers?q=${phone}`)).json()).items.length, { timeout: 15000 }).toBe(1);
});
