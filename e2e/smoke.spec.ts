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

test('garage upgrade persists in localStorage across reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await expect(page.locator('[data-start="true"]')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: /garage/i }).first().click();
  await expect(page.getByRole('button', { name: /back to streets/i })).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: /performance/i }).click();
  const initialCash = await page.evaluate(() => {
    const raw = window.localStorage.getItem('streetline_overdrive_save_v1');
    return raw ? (JSON.parse(raw) as { bankedCash: number }).bankedCash : 28000;
  });

  // Buy first affordable upgrade button in Performance tab
  await page.getByRole('button', { name: /\$[\d,]+/ }).first().click();

  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const raw = window.localStorage.getItem('streetline_overdrive_save_v1');
          return raw ? (JSON.parse(raw) as { bankedCash: number }).bankedCash : -1;
        }),
      { timeout: 15_000 }
    )
    .toBeLessThan(initialCash);

  const afterCash = await page.evaluate(() => {
    const raw = window.localStorage.getItem('streetline_overdrive_save_v1');
    return raw ? (JSON.parse(raw) as { bankedCash: number }).bankedCash : -1;
  });
  expect(afterCash).toBeGreaterThanOrEqual(0);

  await page.reload();
  await expect(page.locator('[data-start="true"]')).toBeVisible({ timeout: 60_000 });
  const persistedCash = await page.evaluate(() => {
    const raw = window.localStorage.getItem('streetline_overdrive_save_v1');
    return raw ? (JSON.parse(raw) as { bankedCash: number }).bankedCash : -1;
  });
  expect(persistedCash).toBe(afterCash);
  expect(errors).toEqual([]);
});

test('map launches Street Race and returns to title cleanly', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/?autostart=1');
  await expect(page.getByRole('button', { name: 'Open City Map' })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Open City Map' }).click();
  await expect(page.getByText('Bayshore Map & Events')).toBeVisible();
  await page.getByText('Neon Loop Circuit').click();
  await expect(page.getByRole('button', { name: 'Pause Game' })).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: 'Pause Game' }).click();
  await expect(page.getByRole('heading', { name: /paused/i })).toBeVisible();
  await page.getByRole('button', { name: /return to title/i }).click();
  await expect(page.locator('[data-start="true"]')).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]);
});

test('build code URL hash imports customization on boot', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await expect(page.locator('[data-start="true"]')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: /garage/i }).first().click();
  await expect(page.getByRole('button', { name: /back to streets/i })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /share/i }).click();
  const code = await page.locator('input[readonly]').inputValue();
  expect(code.startsWith('SL1:')).toBe(true);
  await page.goto('about:blank');
  await page.goto(`/#build=${encodeURIComponent(code)}`);
  await expect(page.locator('[data-start="true"]')).toBeVisible({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('keyboard pause, resume, reset, and pursuit tech keys work without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/?autostart=1');
  await expect(page.getByRole('button', { name: 'Open City Map' })).toBeVisible({ timeout: 60_000 });

  await page.keyboard.press('1');
  await page.keyboard.press('2');
  await page.keyboard.press('3');
  await page.keyboard.press('r');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: /paused/i })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /resume/i }).click();
  await expect(page.getByRole('button', { name: 'Open City Map' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('panel light/dark theme toggle persists and photo/remap controls render', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await expect(page.locator('[data-start="true"]')).toBeVisible({ timeout: 60_000 });

  const toggle = page.getByTestId('theme-toggle');
  await expect(toggle).toBeVisible();
  await toggle.click();
  const afterClickTheme = await page.evaluate(() => document.documentElement.dataset.theme);
  expect(afterClickTheme).toBe('light');

  await page.reload();
  await expect(page.locator('[data-start="true"]')).toBeVisible({ timeout: 60_000 });
  const persistedTheme = await page.evaluate(() => document.documentElement.dataset.theme);
  expect(persistedTheme).toBe('light');

  // Paste Build Code box opens on Title
  await page.getByRole('button', { name: /paste build code/i }).click();
  await expect(page.getByLabel('Build code')).toBeVisible();

  // Check Gamepad Remap UI inside Map -> Settings
  await page.goto('/?autostart=1');
  await expect(page.getByRole('button', { name: 'Open City Map' })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Open City Map' }).click();
  await page.getByRole('button', { name: /settings/i }).click();
  await expect(page.getByTestId('remap-throttle')).toBeVisible();
  await page.getByRole('button', { name: 'Cycle Throttle button' }).click();
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const raw = window.localStorage.getItem('streetline_gamepad_v1');
          return raw ? (JSON.parse(raw) as { throttle: number }).throttle : -1;
        }),
      { timeout: 15_000 }
    )
    .toBe(8);

  // Check Photo PNG and Record Clip buttons on Pause modal
  await page.getByRole('button', { name: 'Close Map' }).click();
  await page.getByRole('button', { name: 'Pause Game' }).click();
  await expect(page.getByRole('button', { name: /photo png/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /record clip/i })).toBeVisible();
  expect(errors).toEqual([]);
});

test('minimal HUD toggle, transmission mode persistence, and garage rev preview work', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/?autostart=1');
  await expect(page.getByRole('button', { name: 'Open City Map' })).toBeVisible({ timeout: 60_000 });

  // Toggle Minimal HUD on and back off
  await page.getByRole('button', { name: 'Toggle Minimal HUD' }).click();
  await expect(page.getByRole('button', { name: 'Show Full HUD' })).toBeVisible();
  await page.getByRole('button', { name: 'Show Full HUD' }).click();
  await expect(page.getByRole('button', { name: 'Toggle Minimal HUD' })).toBeVisible();

  // Switch transmission to Manual in Map -> Settings and verify localStorage persistence
  await page.getByRole('button', { name: 'Open City Map' }).click();
  await page.getByRole('button', { name: /settings/i }).click();
  await page.getByTestId('transmission-manual').click();
  await expect(page.getByTestId('remap-shiftUpKey')).toBeVisible();
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const raw = window.localStorage.getItem('streetline_overdrive_save_v1');
          return raw ? (JSON.parse(raw) as { settings: { transmissionMode: string } }).settings.transmissionMode : '';
        }),
      { timeout: 15_000 }
    )
    .toBe('manual');

  // Verify Garage Exhaust Rev button renders cleanly without errors
  await page.goto('/');
  await expect(page.locator('[data-start="true"]')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: /garage/i }).first().click();
  await expect(page.getByRole('button', { name: /back to streets/i })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /exhaust/i }).click();
  await expect(page.getByRole('button', { name: /rev exhaust note/i })).toBeVisible();
  await page.getByRole('button', { name: /rev exhaust note/i }).click();
  expect(errors).toEqual([]);
});

test('hashchange imports build code live without full page reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await expect(page.locator('[data-start="true"]')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: /garage/i }).first().click();
  await expect(page.getByRole('button', { name: /back to streets/i })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('DUR', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /share/i }).click();
  const code = await page.locator('input[readonly]').inputValue();
  expect(code.startsWith('SL1:')).toBe(true);

  await page.getByRole('button', { name: /back to streets/i }).click();
  await expect(page.getByRole('button', { name: 'Open City Map' })).toBeVisible({ timeout: 30_000 });

  // Trigger hashchange in the already-open tab — should immediately jump into Garage
  await page.evaluate((c) => {
    window.location.hash = `build=${encodeURIComponent(c)}`;
  }, code);
  await expect(page.getByRole('button', { name: /back to streets/i })).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('career qualifier banner, rival side-bet dropdown, and radio station persist cleanly', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/?autostart=1');
  await expect(page.getByRole('button', { name: 'Open City Map' })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Open City Map' }).click();

  // Qualifier banner + side-bet dropdown parity
  await expect(page.getByTestId('launch-qualifier')).toBeVisible();
  const sideBetSelect = page.getByLabel('Select rival side-bet');
  await expect(sideBetSelect).toBeVisible();
  const optionsText = await sideBetSelect.locator('option').allTextContents();
  expect(optionsText.some((t) => t.includes('Koda V.') && t.includes('Volta RS-3'))).toBe(true);
  expect(optionsText.some((t) => t.includes('Nova D.') && t.includes('Corteza V10'))).toBe(true);

  // Radio station selector persists in localStorage
  await page.getByRole('button', { name: /settings/i }).click();
  await page.getByTestId('radio-station-phonk').click();
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const raw = window.localStorage.getItem('streetline_overdrive_save_v1');
          return raw ? (JSON.parse(raw) as { settings: { radioStation?: string } }).settings.radioStation : '';
        }),
      { timeout: 15_000 }
    )
    .toBe('phonk');
  expect(errors).toEqual([]);
});

test('autostart emits no AudioContext autoplay warnings before user gesture', async ({ page }) => {
  const audioWarnings: string[] = [];
  page.on('console', (msg) => {
    const text = msg.text();
    if (/audiocontext/i.test(text) && /(not allowed|resume|gesture|autoplay)/i.test(text)) {
      audioWarnings.push(text);
    }
  });

  await page.goto('/?autostart=1');
  await expect(page.getByRole('button', { name: 'Open City Map' })).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(500);
  expect(audioWarnings).toEqual([]);
});

test('mobile driving HUD has zero horizontal overflow and non-overlapping top controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?autostart=1');
  const mapBtn = page.getByRole('button', { name: 'Open City Map' });
  await expect(mapBtn).toBeVisible({ timeout: 60_000 });

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const mapBox = await mapBtn.boundingBox();
  const pauseBox = await page.getByRole('button', { name: 'Pause Game' }).boundingBox();
  expect(mapBox).not.toBeNull();
  expect(pauseBox).not.toBeNull();
  if (mapBox && pauseBox) {
    const overlaps =
      mapBox.x < pauseBox.x + pauseBox.width &&
      mapBox.x + mapBox.width > pauseBox.x &&
      mapBox.y < pauseBox.y + pauseBox.height &&
      mapBox.y + mapBox.height > pauseBox.y;
    expect(overlaps).toBe(false);
  }
  await expect(page.getByTestId('touch-handbrake')).toBeVisible();
});

test('weather preset, SFX volume slider, Photo Mode, KeyN radio toast, and live #ghost= work cleanly', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/?autostart=1');
  await expect(page.getByRole('button', { name: 'Open City Map' })).toBeVisible({ timeout: 60_000 });

  // Radio toast on KeyN
  await page.keyboard.press('n');
  await expect(page.getByTestId('radio-toast')).toBeVisible({ timeout: 5_000 });

  // Weather preset & SFX slider persist in localStorage
  await page.getByRole('button', { name: 'Open City Map' }).click();
  await page.getByRole('button', { name: /settings/i }).click();
  await page.getByTestId('weather-preset-rain').click();
  await page.getByTestId('sfx-volume-slider').fill('0.55');
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const raw = window.localStorage.getItem('streetline_overdrive_save_v1');
          const parsed = raw ? (JSON.parse(raw) as { settings: { weather?: string; sfxVolume?: number } }) : null;
          return `${parsed?.settings?.weather ?? ''}:${parsed?.settings?.sfxVolume ?? ''}`;
        }),
      { timeout: 15_000 }
    )
    .toBe('rain:0.55');

  // World Map tab & activity star counter
  await page.getByRole('button', { name: /world map/i }).click();
  await expect(page.getByTestId('world-map-canvas')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('map-stars-count')).toBeVisible({ timeout: 10_000 });

  // Photo Mode open, lens/grid/lights controls & exit
  await page.getByRole('button', { name: 'Close Map' }).click();
  await page.getByRole('button', { name: 'Pause Game' }).click();
  await page.getByTestId('open-photo-mode').click();
  await expect(page.getByTestId('exit-photo-mode')).toBeVisible({ timeout: 10_000 });
  await page.getByTestId('photo-grid-toggle').click();
  await page.getByRole('button', { name: '85mm' }).click();
  await page.getByRole('button', { name: 'Dutch' }).click();
  await page.getByRole('button', { name: /LIGHTS/i }).click();
  await page.getByTestId('exit-photo-mode').click();
  await expect(page.getByRole('button', { name: 'Open City Map' })).toBeVisible({ timeout: 10_000 });

  // Fake #ghost= payload must be strictly rejected and NOT stored
  await page.evaluate(() => {
    window.location.hash = 'ghost=G1%3Atest%3A123';
  });
  await page.waitForTimeout(400);
  const rejectedGhost = await page.evaluate(() => {
    const raw = window.localStorage.getItem('streetline_overdrive_save_v1');
    const parsed = raw ? (JSON.parse(raw) as { bestGhosts?: Record<string, string> }) : null;
    return parsed?.bestGhosts?.street_circuit ?? '';
  });
  expect(rejectedGhost).toBe('');

  // Valid #ghost= hashchange saves imported ghost code without reload
  const validGhost = 'G1:phantom_x05:1.20:0,0,0,0,0,0,40,0,0,0,80,0,0,0,120,0';
  await page.evaluate((g) => {
    window.location.hash = `ghost=${encodeURIComponent(g)}`;
  }, validGhost);
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const raw = window.localStorage.getItem('streetline_overdrive_save_v1');
          const parsed = raw ? (JSON.parse(raw) as { bestGhosts?: Record<string, string> }) : null;
          return parsed?.bestGhosts?.street_circuit ?? '';
        }),
      { timeout: 10_000 }
    )
    .toBe(validGhost);

  expect(errors).toEqual([]);
});



