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
  expect(errors).toEqual([]);
});