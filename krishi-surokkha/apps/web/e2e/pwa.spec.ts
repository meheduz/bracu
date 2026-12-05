import { expect, test } from '@playwright/test';

test('service worker installs and serves the offline page', async ({ page, context }) => {
  await page.goto('/login');
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(scope).toContain('/');
  await page.reload(); // let the worker control the page
  await context.setOffline(true);
  await page.goto('/clinic').catch(() => {});
  await expect(page.locator('body')).toContainText(/সংযোগ|offline/i);
  await context.setOffline(false);
});

test('manifest is valid', async ({ request }) => {
  const m = await (await request.get('/manifest.webmanifest')).json();
  expect(m.start_url).toBeTruthy();
  expect(m.icons.length).toBeGreaterThan(0);
});
