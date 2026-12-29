import { test, expect } from '@playwright/test';
import { makePng, collectPageErrors } from './helpers.mjs';

test('mobile: index and crop layout work with touch viewport', async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.goto('/tools/');
  await expect(page.locator('h1')).toHaveText('图片工具箱');
  await expect(page.locator('.tool-card')).toHaveCount(27);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(2);

  await page.goto('/tool/?t=crop');
  await page.locator('#toolFile').setInputFiles({
    name: 'sample.png',
    mimeType: 'image/png',
    buffer: makePng(320, 240),
  });
  await expect(page.locator('#toolPreview canvas').first()).toBeVisible();
  await page.locator('#toolRun').click();
  await expect(page.locator('#toolResult .result-item').first()).toBeVisible();

  // resize: live drag box works in the narrow mobile layout
  await page.goto('/tool/?t=resize');
  await page.locator('#toolFile').setInputFiles({
    name: 'sample.png',
    mimeType: 'image/png',
    buffer: makePng(320, 240),
  });
  await expect(page.locator('.crop-box.is-resize')).toBeVisible();
  const mobileHandle = page.locator('.crop-box.is-resize .crop-h.se');
  await mobileHandle.scrollIntoViewIfNeeded();
  const hb = await mobileHandle.boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 - 60, hb.y + hb.height / 2 - 45, { steps: 6 });
  await page.mouse.up();
  const mobileW = Number(await page.locator('#tf_width').inputValue());
  const mobileH = Number(await page.locator('#tf_height').inputValue());
  // CSS display width is scaled down in narrow layout, so assert direction + aspect rather than exact pixels
  expect(mobileW).toBeGreaterThan(200);
  expect(mobileW).toBeLessThan(300);
  expect(Math.abs(mobileH / mobileW - 0.75)).toBeLessThan(0.02);
  const overflow2 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow2).toBeLessThanOrEqual(2);
  expect(errors).toEqual([]);
});