import { test, expect } from '@playwright/test';
import { collectPageErrors } from './helpers.mjs';

test('smoke: toolbox and a tool page load cleanly', async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.goto('/tools/');
  await expect(page.locator('.tool-card')).toHaveCount(27);
  await page.goto('/tool/?t=compress');
  await expect(page.locator('#toolRoot h1')).not.toHaveText('');
  expect(errors).toEqual([]);
});