import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { login } from './helpers';

async function audit(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  const issues = r.violations.map((v) => `${path} ${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
  return issues;
}

test('login page has no WCAG A/AA violations', async ({ page }) => {
  expect(await audit(page, '/login')).toEqual([]);
});

test('farmer pages', async ({ page }) => {
  await login(page, 'farmer');
  const all = [];
  for (const p of ['/farmer', '/farmer/report']) all.push(...await audit(page, p));
  expect(all).toEqual([]);
});

test('staff pages', async ({ page }) => {
  await login(page, 'admin.sunamganj');
  const all = [];
  for (const p of ['/officer', '/farmers', '/clinic', '/climate', '/advisories', '/ivr', '/followups', '/referrals',
    '/iot', '/analytics', '/map', '/resources', '/rules', '/admin', '/account']) all.push(...await audit(page, p));
  expect(all).toEqual([]);
});
