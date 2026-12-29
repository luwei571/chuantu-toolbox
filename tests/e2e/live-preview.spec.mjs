import { test, expect } from '@playwright/test';
import { makePng, collectPageErrors } from './helpers.mjs';

async function makeJpeg(page) {
  await page.setContent(
    '<canvas id="c" width="320" height="240"></canvas><script>' +
      'const x=document.getElementById("c").getContext("2d");' +
      'for(let y=0;y<240;y+=8)for(let z=0;z<320;z+=8){x.fillStyle=`rgb(${(z*3)%256},${(y*2)%256},${(z+y)%256})`;x.fillRect(z,y,8,8);}' +
      'for(let i=0;i<50;i++){x.fillStyle=`rgb(${i*37%255},${i*71%255},${i*113%255})`;x.beginPath();x.arc(i*31%320,i*53%240,i*7%40+5,0,7);x.fill();}' +
      '</script>',
  );
  return page.locator('#c').screenshot({ type: 'jpeg', quality: 95 });
}

async function snapshot(page) {
  return page.locator('#toolPreview canvas').first().evaluate((c) => {
    const u = c.toDataURL();
    let h = 0;
    for (let i = 0; i < u.length; i += 13) h = (h * 33 + u.charCodeAt(i)) >>> 0;
    return {
      w: c.width,
      h: c.height,
      hash: h,
      cap: document.querySelector('#toolPreview .tool-preview-cap')?.innerText || '',
    };
  });
}

async function waitForPreview(page) {
  await expect(page.locator('#toolPreview canvas').first()).toBeVisible();
  await expect
    .poll(async () => (await snapshot(page)).cap.length, { timeout: 10_000 })
    .toBeGreaterThan(5);
  return snapshot(page);
}

async function waitForChange(page, before, timeout = 8_000) {
  await expect
    .poll(async () => JSON.stringify(await snapshot(page)) !== JSON.stringify(before), { timeout })
    .toBe(true);
  return snapshot(page);
}

async function setColor(page, selector, value) {
  await page.locator(selector).evaluate((el, v) => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

async function openWithImage(page, id, buffer, name = 'sample.png', mimeType = 'image/png') {
  await page.goto(`/tool/?t=${id}`);
  await page.locator('#toolFile').setInputFiles({ name, mimeType, buffer });
  return waitForPreview(page);
}

test.describe('live preview', () => {
  test('compress previews real JPG quality; PNG is lossless and disables inapplicable controls', async ({ page }) => {
    const errors = collectPageErrors(page);
    const jpeg = await makeJpeg(page);

    let before = await openWithImage(page, 'compress', jpeg, 'photo.jpg', 'image/jpeg');
    await expect(page.locator('#tf_quality')).toBeEnabled();
    await expect(page.locator('#tf_png_level')).toBeDisabled();
    await page.locator('#tf_quality').fill('30');
    const after = await waitForChange(page, before);
    expect(after.cap).toContain('实时JPG压缩预览');
    expect(after.cap).toContain('质量 30%');

    await page.locator('#toolFile').setInputFiles({ name: 'screen.png', mimeType: 'image/png', buffer: makePng(400, 300) });
    await expect(page.locator('#tf_quality')).toBeDisabled();
    await expect(page.locator('#tf_png_level')).toBeEnabled();
    await expect(page.locator('#toolPreview .tool-preview-cap')).toContainText('PNG 无损重编码');
    await expect(page.locator('#toolPreview .tool-preview-cap')).toContainText('压缩级别 9');
    await page.locator('#tf_png_level').selectOption('6');
    await expect(page.locator('#toolPreview .tool-preview-cap')).toContainText('压缩级别 6');
    expect(errors).toEqual([]);
  });

  test('every tool page has a working live preview', async ({ page }) => {
    test.setTimeout(240_000);
    const errors = collectPageErrors(page);
    const png = makePng(400, 300);
    const png2 = makePng(260, 180, [220, 120, 50]);
    const jpeg = await makeJpeg(page);

    // 无文件工具：改参数即重绘
    await page.goto('/tool/?t=solidbg');
    let before = await waitForPreview(page);
    await setColor(page, '#tf_color1', '#ff3366');
    await waitForChange(page, before);

    await page.goto('/tool/?t=barcode');
    await expect(page.locator('#toolPreview .empty')).toBeVisible();
    await page.locator('#tf_data').fill('ABC-12345');
    before = await waitForPreview(page);
    await page.locator('#tf_type').selectOption('code39');
    await waitForChange(page, before);

    // 有文件工具：每一个都要随主要参数变化
    const cases = [
      ['resize', async () => page.locator('#tf_width').fill('120')],
      ['rotate', async () => page.locator('#tf_angle').selectOption('180')],
      ['convert', async () => page.locator('#tf_quality').fill('30')],
      ['watermark', async () => page.locator('#tf_text').fill('LIVE WATERMARK')],
      ['round', async () => page.locator('#tf_radius').fill('120')],
      ['adjust', async () => page.locator('#tf_brightness').fill('60')],
      ['border', async () => page.locator('#tf_width').fill('80')],
      ['bgfill', async () => setColor(page, '#tf_bg', '#ff0000')],
      ['mosaic', async () => page.locator('#tf_block').fill('60')],
      ['split', async () => page.locator('#tf_rows').fill('5')],
      ['emboss', async () => page.locator('#tf_gray').uncheck()],
      ['edge', async () => page.locator('#tf_look').selectOption('dark')],
      ['sketch', async () => page.locator('#tf_keep_color').check()],
      ['duotone', async () => setColor(page, '#tf_dark', '#ff0000')],
      ['woodcut', async () => page.locator('#tf_threshold').fill('80')],
      ['aged', async () => page.locator('#tf_tone').selectOption('green')],
      ['dither', async () => page.locator('#tf_levels').selectOption('8')],
      ['noise', async () => page.locator('#tf_strength').fill('120')],
      ['iconpack', async () => page.locator('#tf_preset').selectOption('mobile')],
      ['targetsize', async () => page.locator('#tf_target_kb').fill('10')],
    ];

    for (const [id, change] of cases) {
      const file = id === 'exif' ? [jpeg, 'photo.jpg', 'image/jpeg'] : [png, 'sample.png', 'image/png'];
      before = await openWithImage(page, id, ...file);
      await change();
      await waitForChange(page, before, id === 'targetsize' ? 10_000 : 8_000);
    }

    // 去 EXIF：JPG 下改质量要立即变；PNG 下质量参数禁用
    before = await openWithImage(page, 'exif', jpeg, 'photo.jpg', 'image/jpeg');
    await page.locator('#tf_quality').fill('30');
    const exifAfter = await waitForChange(page, before);
    expect(exifAfter.cap).toContain('质量 30%');
    await page.locator('#toolFile').setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: png });
    await expect(page.locator('#tf_quality')).toBeDisabled();
    await expect(page.locator('#toolPreview .tool-preview-cap')).toContainText('PNG 无损');

    // 拼长图：两张图 + 改方向
    await page.goto('/tool/?t=merge');
    await page.locator('#toolFile').setInputFiles([
      { name: 'a.png', mimeType: 'image/png', buffer: png },
      { name: 'b.png', mimeType: 'image/png', buffer: png2 },
    ]);
    await expect(page.locator('#toolPreview .tool-preview-cap')).toContainText('2 张');
    before = await snapshot(page);
    await page.locator('#tf_direction').selectOption('h');
    await waitForChange(page, before);

    // 裁剪：拖动裁剪框会更新选区
    await page.goto('/tool/?t=crop');
    await page.locator('#toolFile').setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: png });
    before = await waitForPreview(page);
    const box = await page.locator('#toolPreview canvas').first().boundingBox();
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.75, { steps: 8 });
    await page.mouse.up();
    await waitForChange(page, before);

    // 吸管：点击图片取色
    await page.goto('/tool/?t=palette');
    await page.locator('#toolFile').setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: png });
    await expect(page.locator('#toolPreview canvas').first()).toBeVisible();
    const pbox = await page.locator('#toolPreview canvas').first().boundingBox();
    await page.mouse.click(pbox.x + pbox.width / 2, pbox.y + pbox.height / 2);
    await expect(page.locator('#paletteInfo .palette-now')).toContainText('#');

    expect(errors).toEqual([]);
  });
});