import { test, expect } from '@playwright/test';

test('title screen boots with the four primary actions', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await expect(page.locator('[data-start="true"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: /free roam/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /play event/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /garage/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /lockdown/i })).toBeVisible();
  expect(errors).toEqual([]);
});

test('free roam enters the driving HUD', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-start="true"]').click({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Open City Map' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause Game' })).toBeVisible();
  await expect(page.locator('canvas').first()).toBeVisible();
});

test('autostart query parameter launches directly into gameplay', async ({ page }) => {
  await page.goto('/?autostart=1');
  await expect(page.getByRole('button', { name: 'Open City Map' })).toBeVisible({ timeout: 60_000 });
});

test('phone viewport has no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('[data-start="true"]')).toBeVisible({ timeout: 60_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
