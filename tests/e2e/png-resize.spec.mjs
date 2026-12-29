import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { makePng, collectPageErrors } from './helpers.mjs';

function parsePng(buf) {
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  let off = 8, ihdr = null, idat = [], sawIend = false;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString('ascii');
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') ihdr = data;
    if (type === 'IDAT') idat.push(data);
    if (type === 'IEND') sawIend = true;
    off += 12 + len;
  }
  expect(sawIend).toBe(true);
  expect(ihdr).toBeTruthy();
  return {
    width: ihdr.readUInt32BE(0),
    height: ihdr.readUInt32BE(4),
    colorType: ihdr[9],
    idat: Buffer.concat(idat),
  };
}

async function compressPng(page, input, level) {
  await page.goto('/tool/?t=compress');
  await page.locator('#toolFile').setInputFiles(input);
  await expect(page.locator('#toolPreview canvas').first()).toBeVisible();
  await expect(page.locator('#tf_png_level')).toBeEnabled();
  await page.locator('#tf_png_level').selectOption(String(level));
  await page.locator('#toolRun').click();
  await expect(page.locator('#toolResult .result-item').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#toolResult .result-item').first()).toContainText(`PNG 压缩级别 ${level}`);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#toolResult [data-dl]').first().click(),
  ]);
  return { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) };
}

test.describe('PNG compression level and resize drag', () => {
  test('PNG compression level 6/9 is honored by the fflate-based PNG encoder', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = collectPageErrors(page);

    // Deterministic gradient + pseudo-noise image so level 6 vs 9 has real compression work to do.
    const inputB64 = await page.evaluate(async () => {
      const w = 480, h = 320, c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d');
      for (let y = 0; y < h; y++) for (let px = 0; px < w; px += 2) {
        const seed = (px * 374761393 + y * 668265263) >>> 0;
        const n = (seed ^ (seed >>> 13)) & 255;
        const r = (px * 0.45 + n * 0.25) & 255, g = (y * 0.6 + n * 0.35) & 255, b = ((px + y) * 0.3 + n * 0.2) & 255;
        x.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
        x.fillRect(px, y, 2, 1);
      }
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      const u = new Uint8Array(await blob.arrayBuffer());
      let s = ''; for (const v of u) s += String.fromCharCode(v);
      return btoa(s);
    });
    const input = { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(inputB64, 'base64') };

    const out6 = await compressPng(page, input, 6);
    expect(out6.name).toBe('photo-compressed.png');
    const png6 = parsePng(out6.bytes);
    expect(png6.width).toBe(480);
    expect(png6.height).toBe(320);
    expect(png6.colorType).toBe(2); // opaque RGB, smaller than RGBA like libpng/GD
    expect(png6.idat.subarray(0, 2).toString('hex')).toBe('789c'); // zlib level 6

    const out9 = await compressPng(page, input, 9);
    const png9 = parsePng(out9.bytes);
    expect(png9.width).toBe(480);
    expect(png9.height).toBe(320);
    expect(png9.idat.subarray(0, 2).toString('hex')).toBe('78da'); // zlib level 9
    expect(png9.idat.length).toBeLessThanOrEqual(png6.idat.length);

    // Decoded pixels must be identical to the source (lossless); verify via browser decode.
    const same = await page.evaluate(async ({ a, b }) => {
      async function pix(b64) {
        const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
        const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const x = c.getContext('2d'); x.drawImage(img, 0, 0);
        return Array.from(x.getImageData(0, 0, c.width, c.height).data);
      }
      const pa = await pix(a), pb = await pix(b);
      if (pa.length !== pb.length) return false;
      for (let i = 0; i < pa.length; i++) if (pa[i] !== pb[i]) return false;
      return true;
    }, { a: input.buffer.toString('base64'), b: out9.bytes.toString('base64') });
    expect(same).toBe(true);

    expect(out9.bytes.length).toBeLessThanOrEqual(out6.bytes.length);

    // Transparent PNG keeps RGBA color type and alpha channel
    const transparentB64 = await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 32; c.height = 32;
      const x = c.getContext('2d'); x.clearRect(0, 0, 32, 32);
      x.fillStyle = '#3366cc'; x.fillRect(8, 8, 16, 16);
      const b = await new Promise((r) => c.toBlob(r, 'image/png'));
      const u = new Uint8Array(await b.arrayBuffer());
      let s = ''; for (const v of u) s += String.fromCharCode(v);
      return btoa(s);
    });
    const outAlpha = await compressPng(page, { name: 'alpha.png', mimeType: 'image/png', buffer: Buffer.from(transparentB64, 'base64') }, 9);
    const pngAlpha = parsePng(outAlpha.bytes);
    expect(pngAlpha.colorType).toBe(6);
    const alphaPx = await page.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const corner = Array.from(x.getImageData(0, 0, 1, 1).data);
      const center = Array.from(x.getImageData(16, 16, 1, 1).data);
      return { corner, center };
    }, outAlpha.bytes.toString('base64'));
    expect(alphaPx.corner[3]).toBe(0);
    expect(alphaPx.center).toEqual([51, 102, 204, 255]);

    expect(errors).toEqual([]);
  });

  test('resize live preview drag box updates dimensions and keeps aspect ratio', async ({ page }) => {
    const errors = collectPageErrors(page);
    await page.goto('/tool/?t=resize');
    await page.locator('#toolFile').setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: makePng(400, 300) });
    await expect(page.locator('#toolPreview canvas').first()).toBeVisible();
    const cap = page.locator('#toolPreview .tool-preview-cap');
    await expect(cap).toContainText('原图 400×300');
    await expect(cap).toContainText('输出 400×300');

    const box = page.locator('.crop-box.is-resize');
    await expect(box).toBeVisible();
    await expect(box.locator('.crop-h')).toHaveCount(8);

    async function dragHandle(dir, dx, dy) {
      const hb = await box.locator('.crop-h.' + dir).boundingBox();
      await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
      await page.mouse.down();
      await page.mouse.move(hb.x + hb.width / 2 + dx, hb.y + hb.height / 2 + dy, { steps: 8 });
      await page.mouse.up();
    }
    async function canvasSize() {
      return await page.locator('#toolPreview canvas').first().evaluate((c) => c.width + 'x' + c.height);
    }

    // Drag SE corner inward: 400x300 -> 300x225 (aspect ratio locked)
    await dragHandle('se', -100, -75);
    await expect(page.locator('#tf_width')).toHaveValue('300');
    await expect(page.locator('#tf_height')).toHaveValue('225');
    await expect.poll(canvasSize).toBe('300x225');
    await expect(cap).toContainText('输出 300×225');

    // Upscale unchecked: dragging outward clamps at original size
    await dragHandle('e', 250, 0);
    await expect(page.locator('#tf_width')).toHaveValue('400');
    await expect(page.locator('#tf_height')).toHaveValue('300');

    // Enable upscale, drag east +80 -> 480x360
    await page.locator('#tf_upscale').check();
    await dragHandle('e', 80, 0);
    await expect(page.locator('#tf_width')).toHaveValue('480');
    await expect(page.locator('#tf_height')).toHaveValue('360');
    await expect.poll(canvasSize).toBe('480x360');

    // Percent mode -> drag switches to pixel mode and updates all fields
    await page.locator('#tf_mode').selectOption('percent');
    await page.locator('#tf_percent').fill('50');
    await expect.poll(canvasSize).toBe('200x150');
    await dragHandle('se', 50, 37);
    await expect(page.locator('#tf_mode')).toHaveValue('pixel');
    await expect(page.locator('#tf_width')).toHaveValue('250');
    await expect(page.locator('#tf_height')).toHaveValue('188');
    await expect(page.locator('#tf_percent')).toHaveValue('63');
    await expect(cap).toContainText('输出 250×188');

    expect(errors).toEqual([]);
  });
});