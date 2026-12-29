import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { collectPageErrors } from './helpers.mjs';

async function solidPng(page, width, height, rgb) {
  const b64 = await page.evaluate(async ({ width, height, rgb }) => {
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    const x = c.getContext('2d');
    x.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
    x.fillRect(0, 0, width, height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (const v of buf) s += String.fromCharCode(v);
    return btoa(s);
  }, { width, height, rgb });
  return Buffer.from(b64, 'base64');
}

async function fileFromPng(page, width, height, rgb, name = 'sample.png') {
  return { name, mimeType: 'image/png', buffer: await solidPng(page, width, height, rgb) };
}

async function pixelPng(page, width, height, pixelFnSource, name = 'pixels.png') {
  const b64 = await page.evaluate(async ({ width, height, pixelFnSource }) => {
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    const x = c.getContext('2d');
    const img = x.createImageData(width, height);
    // eslint-disable-next-line no-new-func
    const fn = new Function('x', 'y', 'w', 'h', 'return (' + pixelFnSource + ')(x, y, w, h);');
    for (let y = 0; y < height; y++) for (let xx = 0; xx < width; xx++) {
      const rgb = fn(xx, y, width, height), i = (y * width + xx) * 4;
      img.data[i] = rgb[0]; img.data[i + 1] = rgb[1]; img.data[i + 2] = rgb[2]; img.data[i + 3] = rgb[3] == null ? 255 : rgb[3];
    }
    x.putImageData(img, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (const v of buf) s += String.fromCharCode(v);
    return btoa(s);
  }, { width, height, pixelFnSource });
  return { name, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

async function runTool(page, tool, files, setup, resultIndex = 0) {
  await page.goto(`/tool/?t=${tool}`);
  if (files) {
    const list = Array.isArray(files) ? files : [files];
    await page.locator('#toolFile').setInputFiles(list);
  }
  if (setup) await setup(page);
  await page.locator('#toolRun').click();
  const items = page.locator('#toolResult .result-item');
  await expect(items.nth(resultIndex)).toBeVisible({ timeout: 20_000 });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#toolResult [data-dl]').nth(resultIndex).click(),
  ]);
  return { buffer: readFileSync(await download.path()), name: download.suggestedFilename() };
}

test.describe('legacy toolbox parity', () => {
  test('adjust uses old GD brightness/contrast/sepia math and preserves format', async ({ page }) => {
    const errors = collectPageErrors(page);
    const png = await fileFromPng(page, 8, 8, [100, 150, 200]);

    let r = await runTool(page, 'adjust', png, (p) => p.locator('#tf_brightness').fill('40'));
    expect(r.name).toMatch(/-adjusted\.png$/);
    let img = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, 1, 1).data; return [c.width, c.height, d[0], d[1], d[2]];
    }, r.buffer.toString('base64'));
    expect(img).toEqual([8, 8, 160, 210, 255]);

    r = await runTool(page, 'adjust', png, (p) => p.locator('#tf_contrast').fill('30'));
    img = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]];
    }, r.buffer.toString('base64'));
    const factor = ((100 - (-Math.round(30 * 1.2))) / 100) ** 2;
    const expectContrast = [100, 150, 200].map((c) => Math.min(255, Math.floor(((c / 255 - 0.5) * factor + 0.5) * 255)));
    expect(img).toEqual(expectContrast);

    r = await runTool(page, 'adjust', png, (p) => p.locator('#tf_sepia').check());
    img = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]];
    }, r.buffer.toString('base64'));
    // gray = floor((299*100+587*150+114*200)/1000) = 140; + [70,42,12]
    expect(img).toEqual([210, 182, 152]);

    // JPG input stays JPG
    const jpgB64 = await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 12; c.height = 12;
      const x = c.getContext('2d'); x.fillStyle = '#808080'; x.fillRect(0, 0, 12, 12);
      const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (const v of u) s += String.fromCharCode(v); return btoa(s);
    });
    const jpg = { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpgB64, 'base64') };
    r = await runTool(page, 'adjust', jpg, (p) => p.locator('#tf_brightness').fill('10'));
    expect(r.name).toMatch(/-adjusted\.jpg$/);
    expect(errors).toEqual([]);
  });

  test('edge uses legacy Laplacian line art; dither uses 4x4 Bayer; aged uses GD colorize; emboss uses GD kernel', async ({ page }) => {
    const errors = collectPageErrors(page);

    // single dark pixel on white: old Laplacian line art leaves only the center pixel black
    const dot = await pixelPng(page, 9, 9, '(x,y)=> (x===4&&y===4) ? [0,0,0] : [255,255,255]');
    let r = await runTool(page, 'edge', dot);
    expect(r.name).toMatch(/-edge\.png$/);
    let stats = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      const at = (px, py) => { const i = (py * c.width + px) * 4; return [d[i], d[i + 1], d[i + 2]]; };
      let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) dark++;
      return { center: at(4, 4), corner: at(0, 0), dark };
    }, r.buffer.toString('base64'));
    expect(stats).toEqual({ center: [0, 0, 0], corner: [255, 255, 255], dark: 1 });

    // solid 128 with 2 levels: legacy 4x4 Bayer ordered pattern -> exact checkerboard
    const gray128 = await fileFromPng(page, 8, 8, [128, 128, 128]);
    r = await runTool(page, 'dither', gray128, (p) => p.locator('#tf_levels').selectOption('2'));
    expect(r.name).toMatch(/-dither-2\.png$/);
    const pattern = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      let wrong = 0;
      for (let y = 0; y < c.height; y++) for (let xx = 0; xx < c.width; xx++) {
        const i = (y * c.width + xx) * 4, expect = (xx + y) % 2 === 1 ? 255 : 0;
        if (d[i] !== expect || d[i + 1] !== expect || d[i + 2] !== expect) wrong++;
      }
      return { wrong, first: [d[0], d[1], d[2]] };
    }, r.buffer.toString('base64'));
    expect(pattern).toEqual({ wrong: 0, first: [0, 0, 0] });

    // aged brown 55 on [100,150,200] -> gray 141 + [53,32,15] = [194,173,156] (JPG tolerance)
    const solid = await fileFromPng(page, 16, 16, [100, 150, 200]);
    r = await runTool(page, 'aged', solid);
    expect(r.name).toMatch(/-aged\.jpg$/);
    const agedPx = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/jpeg;base64,' + b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0);
      return Array.from(x.getImageData(8, 8, 1, 1).data).slice(0, 3);
    }, r.buffer.toString('base64'));
    [194, 173, 156].forEach((v, i) => expect(Math.abs(agedPx[i] - v)).toBeLessThanOrEqual(8));

    // emboss kernel: 1.5*top-left - 1.5*bottom-right + 127, then grayscale
    const emb = await pixelPng(page, 5, 5, `(x,y)=>{
      if(x===1&&y===1) return [120,110,100];
      if(x===3&&y===3) return [80,70,80];
      return [100,100,100];
    }`);
    r = await runTool(page, 'emboss', emb);
    expect(r.name).toMatch(/-emboss\.jpg$/);
    const embPx = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/jpeg;base64,' + b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0);
      return Array.from(x.getImageData(2, 2, 1, 1).data).slice(0, 3);
    }, r.buffer.toString('base64'));
    // center: R=1.5*120-1.5*80+127=187, G=1.5*110-1.5*70+127=187, B=1.5*100-1.5*80+127=157 -> luma 183
    embPx.forEach((v) => expect(Math.abs(v - 183)).toBeLessThanOrEqual(10));
    expect(errors).toEqual([]);
  });

  test('round radius 0 keeps whole ellipse; color mode outputs JPG', async ({ page }) => {
    const png = await fileFromPng(page, 100, 50, [180, 90, 40]);
    let r = await runTool(page, 'round', png, (p) => p.locator('#tf_radius').fill('0'));
    expect(r.name).toMatch(/-circle\.png$/);
    const a = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      const at = (px, py) => { const i = (py * c.width + px) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
      return { size: [c.width, c.height], leftEdge: at(2, 25), topMid: at(50, 1), corner: at(0, 0) };
    }, r.buffer.toString('base64'));
    expect(a.size).toEqual([100, 50]);
    expect(a.leftEdge[3]).toBe(255); // ellipse spans full width, old behavior (not cropped circle)
    expect(a.corner[3]).toBe(0);

    r = await runTool(page, 'round', png, async (p) => {
      await p.locator('#tf_radius').fill('20');
      await p.locator('#tf_bgmode').selectOption('color');
      await p.locator('#tf_bg').fill('#336699');
    });
    expect(r.name).toMatch(/-round\.jpg$/);
    const j = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/jpeg;base64,' + b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0);
      const at = (px, py) => Array.from(x.getImageData(px, py, 1, 1).data).slice(0, 3);
      return { corner: at(1, 1), center: at(50, 25) };
    }, r.buffer.toString('base64'));
    [51, 102, 153].forEach((v, i) => expect(Math.abs(j.corner[i] - v)).toBeLessThanOrEqual(8));
    expect(Math.abs(j.center[0] - 180)).toBeLessThanOrEqual(8);
  });

  test('resize fits bbox; merge unifies size like legacy; split floors and keeps format', async ({ page }) => {
    const png400 = await fileFromPng(page, 400, 200, [200, 40, 40], 'wide.png');
    let r = await runTool(page, 'resize', png400, async (p) => {
      await p.locator('#tf_width').fill('300');
      await p.locator('#tf_height').fill('300');
    });
    expect(r.name).toMatch(/-300x150\.png$/);

    const png200 = await fileFromPng(page, 200, 200, [40, 40, 200], 'square.png');
    r = await runTool(page, 'merge', [png400, png200], async (p) => { await p.locator('#tf_gap').fill('0'); });
    expect(r.name).toBe('merged-400x600.jpg');
    const mergeV = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/jpeg;base64,' + b64; await im.decode();
      return [im.naturalWidth, im.naturalHeight];
    }, r.buffer.toString('base64'));
    expect(mergeV).toEqual([400, 600]);

    r = await runTool(page, 'merge', [png400, png200], async (p) => {
      await p.locator('#tf_direction').selectOption('h');
      await p.locator('#tf_width').fill('500');
      await p.locator('#tf_gap').fill('0');
    });
    expect(r.name).toBe('merged-600x200.jpg');
    const mergeH = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/jpeg;base64,' + b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0);
      const at = (px, py) => Array.from(x.getImageData(px, py, 1, 1).data).slice(0, 3);
      return { size: [c.width, c.height], first: at(350, 10), second: at(450, 10) };
    }, r.buffer.toString('base64'));
    expect(mergeH.size).toEqual([600, 200]);
    expect(mergeH.first[0]).toBeGreaterThan(mergeH.first[2]);
    expect(mergeH.second[2]).toBeGreaterThan(mergeH.second[0]);

    // split 31x10 into 3 cols: widths 10,10,11, last tile keeps remainder; JPG stays JPG
    const jpgB64 = await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 31; c.height = 10;
      const x = c.getContext('2d'); x.fillStyle = '#884422'; x.fillRect(0, 0, 31, 10);
      const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
      const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (const v of u) s += String.fromCharCode(v); return btoa(s);
    });
    const jpg = { name: 'strip.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpgB64, 'base64') };
    r = await runTool(page, 'split', jpg, async (p) => {
      await p.locator('#tf_rows').fill('1');
      await p.locator('#tf_cols').fill('3');
    }, 2);
    expect(r.name).toMatch(/-r1c3\.jpg$/);
    const tileW = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/jpeg;base64,' + b64; await im.decode();
      return im.naturalWidth;
    }, r.buffer.toString('base64'));
    expect(tileW).toBe(11);
  });

  test('watermark free coordinates are top-left based and support multiline text', async ({ page }) => {
    const black = await fileFromPng(page, 200, 100, [0, 0, 0]);
    const r = await runTool(page, 'watermark', black, async (p) => {
      await p.locator('#tf_text').fill('AB\nCD');
      await p.locator('#tf_font_size').fill('20');
      await p.locator('#tf_color').fill('#FFFFFF');
      await p.locator('#tf_opacity').fill('100');
      await p.locator('#tf_position').selectOption('free');
      await p.locator('#tf_wx').fill('50');
      await p.locator('#tf_wy').fill('50');
    });
    const bbox = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1, count = 0;
      for (let y = 0; y < c.height; y++) for (let xx = 0; xx < c.width; xx++) {
        const i = (y * c.width + xx) * 4;
        if (d[i] > 128 && d[i + 1] > 128 && d[i + 2] > 128) { count++; minX = Math.min(minX, xx); maxX = Math.max(maxX, xx); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
      }
      return { minX, minY, maxX, maxY, count };
    }, r.buffer.toString('base64'));
    // top-left semantics: wx=50% of 200 -> x=100, wy=50% of 100 -> y=50
    expect(bbox.count).toBeGreaterThan(20);
    expect(bbox.minX).toBeGreaterThanOrEqual(98);
    expect(bbox.minX).toBeLessThan(112);
    expect(bbox.minY).toBeGreaterThanOrEqual(48);
    expect(bbox.minY).toBeLessThan(62);
    expect(bbox.maxY).toBeGreaterThan(bbox.minY + 20); // second line
  });

  test('noise produces gray grains, iconpack ICO has 16/32/48, targetsize auto keeps WebP', async ({ page }) => {
    const black = await fileFromPng(page, 100, 100, [0, 0, 0]);
    let r = await runTool(page, 'noise', black, (p) => p.locator('#tf_strength').fill('200'));
    expect(r.name).toMatch(/-noise\.png$/);
    const noise = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      let mid = 0, lit = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] > 0 || d[i + 1] > 0 || d[i + 2] > 0) lit++;
        if (d[i] === d[i + 1] && d[i + 1] === d[i + 2] && d[i] > 20 && d[i] < 235) mid++;
      }
      return { mid, lit };
    }, r.buffer.toString('base64'));
    expect(noise.lit).toBeGreaterThan(120);
    expect(noise.mid).toBeGreaterThan(40); // random gray, not pure black/white salt-and-pepper

    const icon = await fileFromPng(page, 64, 64, [30, 120, 200], 'icon.png');
    // iconpack results: icon-16.png, icon-32.png, icon-48.png, favicon.ico
    r = await runTool(page, 'iconpack', icon, null, 3);
    expect(r.name).toBe('favicon.ico');
    expect(r.buffer.readUInt16LE(2)).toBe(1); // ICO type
    expect(r.buffer.readUInt16LE(4)).toBe(3); // only 16/32/48
    const icoSizes = [0, 1, 2].map((i) => r.buffer[6 + i * 16]);
    expect(icoSizes).toEqual([16, 32, 48]);

    // WebP input with targetsize format=auto keeps .webp (legacy behavior)
    const webpB64 = await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 120; c.height = 80;
      const x = c.getContext('2d');
      for (let i = 0; i < 120; i += 6) { x.fillStyle = i % 12 ? '#3355aa' : '#eeaa33'; x.fillRect(i, 0, 6, 80); }
      const b = await new Promise((r) => c.toBlob(r, 'image/webp', 0.9));
      const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (const v of u) s += String.fromCharCode(v); return btoa(s);
    });
    const webp = { name: 'pic.webp', mimeType: 'image/webp', buffer: Buffer.from(webpB64, 'base64') };
    r = await runTool(page, 'targetsize', webp, (p) => p.locator('#tf_target_kb').fill('50'));
    expect(r.name).toMatch(/-target\.webp$/);
  });
});