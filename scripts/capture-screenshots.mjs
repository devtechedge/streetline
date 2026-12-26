import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const base = process.env.CAPTURE_URL || 'https://streetline-overdrive.vercel.app';
const outDir = join(process.cwd(), 'docs', 'screenshots');
const publicDir = join(process.cwd(), 'public');
mkdirSync(outDir, { recursive: true });
mkdirSync(publicDir, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  args: ['--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();

async function shot(name) {
  await page.screenshot({ path: join(outDir, name), animations: 'disabled' });
  console.log('captured', name);
}

try {
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.locator('[data-start="true"]').waitFor({ state: 'visible', timeout: 90_000 });
  await page.waitForTimeout(1200);
  await shot('01-title.png');

  await page.locator('[data-start="true"]').click({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Open City Map' }).waitFor({ state: 'visible', timeout: 30_000 });
  await page.waitForTimeout(1500);
  await shot('02-free-roam.png');

  await page.getByRole('button', { name: 'Open City Map' }).click();
  await page.waitForTimeout(800);
  await shot('03-modes-map.png');

  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.locator('[data-start="true"]').waitFor({ state: 'visible', timeout: 90_000 });
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /garage/i }).first().click({ timeout: 20_000 });
  await page.waitForTimeout(2500);
  await shot('05-garage.png');

  await page.goto(`${base}/?autostart=1`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.getByRole('button', { name: 'Open City Map' }).waitFor({ state: 'visible', timeout: 90_000 });
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(2200);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(400);
  await shot('04-driving.png');

  const social = join(outDir, 'social-preview.png');
  const input = await sharp(join(outDir, '01-title.png')).toBuffer();
  await sharp(input)
    .resize(1280, 640, { fit: 'cover', position: 'centre' })
    .png({ compressionLevel: 9, palette: true, quality: 92 })
    .toFile(social);
  copyFileSync(social, join(publicDir, 'social-preview.png'));
  console.log('social preview bytes', statSync(social).size);
} finally {
  await browser.close();
}
