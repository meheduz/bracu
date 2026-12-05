import type { Page } from '@playwright/test';

// Seed credentials from apps/api/scripts/seed.py (dev only).
export const STAFF_PASSWORD = 'krishi-dev-2026';
export const FARMER = { phone: '01712345678', pin: '2580' };

export async function login(page: Page, who: 'farmer' | string) {
  await page.goto('/login');
  if (who === 'farmer') {
    await page.getByRole('tab', { name: 'কৃষক' }).click();
    await page.getByLabel('মোবাইল নম্বর').fill(FARMER.phone);
    await page.getByLabel('পিন').fill(FARMER.pin);
  } else {
    await page.getByLabel('ব্যবহারকারী নাম').fill(who);
    await page.getByLabel('পাসওয়ার্ড').fill(STAFF_PASSWORD);
  }
  await page.getByRole('button', { name: 'লগইন করুন' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}
