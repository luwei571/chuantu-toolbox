import { test, expect } from '@playwright/test';
import { makePng, TOOL_IDS, collectPageErrors } from './helpers.mjs';

test.describe('tools.chuantu.de toolbox (desktop)', () => {
  test('index lists all 27 tools, group filters and search work, and there are no external/API requests', async ({ page, baseURL }) => {
    const errors = collectPageErrors(page);
    const requests = [];
    page.on('request', (req) => requests.push(req.url()));
    await page.goto('/tools/');
    await expect(page.locator('h1')).toHaveText('图片工具箱');
    await expect(page.locator('.tool-card')).toHaveCount(27);
    await expect(page.locator('.tool-group')).toHaveCount(5);
    await expect(page.locator('.tool-chips .chip').first()).toContainText('全部 27');

    await page.locator('.chip', { hasText: '滤镜特效' }).click();
    await expect(page.locator('.tool-card:visible')).toHaveCount(8);

    await page.locator('.chip', { hasText: '全部' }).click();
    await page.locator('#toolsSearch').fill('条码');
    await expect(page.locator('.tool-card:visible')).toHaveCount(1);
    await expect(page.locator('.tool-card:visible')).toContainText('条码批量生成');

    const base = new URL(baseURL).origin;
    const offsite = requests.filter((u) => {
      const parsed = new URL(u);
      return parsed.origin !== base && !['blob:', 'data:'].includes(parsed.protocol);
    });
    expect(offsite).toEqual([]);
    expect(requests.filter((u) => u.includes('/api/'))).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('every tool page renders and produces results in the browser', async ({ page }) => {
    test.setTimeout(180_000);
    const errors = collectPageErrors(page);
    const png = makePng(320, 240);
    const png2 = makePng(200, 160, [220, 120, 50]);

    for (const id of TOOL_IDS) {
      await page.goto(`/tool/?t=${id}`);
      await expect(page.locator('#toolRoot h1')).not.toHaveText('', { timeout: 10_000 });

      if (id === 'palette') {
        await page.locator('#toolFile').setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: png });
        const canvas = page.locator('#toolPreview canvas').first();
        await expect(canvas).toBeVisible();
        const box = await canvas.boundingBox();
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await expect(page.locator('#paletteInfo .palette-now')).toContainText('#');
        continue;
      }

      if (id !== 'solidbg' && id !== 'barcode') {
        const buffer = id === 'merge' ? [png, png2] : png;
        await page.locator('#toolFile').setInputFiles(
          id === 'merge'
            ? [
                { name: 'a.png', mimeType: 'image/png', buffer: png },
                { name: 'b.png', mimeType: 'image/png', buffer: png2 },
              ]
            : { name: 'sample.png', mimeType: 'image/png', buffer },
        );
      }
      if (id === 'barcode') {
        await page.locator('#tf_data').fill('ABC-12345');
      }
      await page.locator('#toolRun').click();
      await expect(page.locator('#toolResult .result-item').first()).toBeVisible({ timeout: 15_000 });
      if (id === 'split') {
        await expect(page.locator('#toolResult .result-item')).toHaveCount(9);
        await expect(page.locator('#toolZip')).toBeVisible();
      }
    }
    expect(errors).toEqual([]);
  });

  test('crop supports dragging on the preview and syncs pixel inputs', async ({ page }) => {
    await page.goto('/tool/?t=crop');
    await page.locator('#toolFile').setInputFiles({
      name: 'sample.png',
      mimeType: 'image/png',
      buffer: makePng(400, 300),
    });
    const canvas = page.locator('#toolPreview canvas').first();
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.75, { steps: 8 });
    await page.mouse.up();
    const w = Number(await page.locator('#tf_w').inputValue());
    const h = Number(await page.locator('#tf_h').inputValue());
    expect(w).toBeGreaterThan(0);
    expect(h).toBeGreaterThan(0);
    await expect(page.locator('#toolPreview .crop-box')).toBeVisible();
  });

  test('English language switch translates the standalone tool page', async ({ page }) => {
    await page.goto('/tool/?t=exif&lang=en');
    await expect(page.locator('#toolRoot h1')).toHaveText('Remove EXIF');
    await expect(page.locator('#toolRun')).toContainText('Process');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });
});