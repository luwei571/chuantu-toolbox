import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const dist = join(root, 'dist');
const tools = [
  'compress', 'resize', 'crop', 'rotate', 'convert', 'exif', 'watermark', 'round',
  'adjust', 'border', 'bgfill', 'mosaic', 'merge', 'split', 'emboss', 'edge',
  'sketch', 'duotone', 'woodcut', 'aged', 'dither', 'noise', 'solidbg', 'iconpack',
  'palette', 'barcode', 'targetsize',
];

test('tool.js defines exactly the 27 expected tools and makes no network requests', () => {
  const source = readFileSync(join(root, 'src/assets/tool.js'), 'utf8');
  const ids = [...source.matchAll(/^\s*tool\('([a-z0-9]+)'/gm)].map((m) => m[1]);
  assert.deepEqual(ids, tools);
  assert.equal(ids.length, 27);
  assert.doesNotMatch(source, /\bfetch\s*\(/);
  assert.doesNotMatch(source, /XMLHttpRequest|sendBeacon|WebSocket|EventSource/);
  assert.doesNotMatch(source, /\/api\//);
});

test('build output is complete and self-contained', () => {
  for (const rel of [
    'index.html',
    'tools/index.html',
    'tool/index.html',
    '404.html',
    'CNAME',
    '.nojekyll',
    'robots.txt',
    'sitemap.xml',
    'manifest.webmanifest',
    'assets/tool.js',
    'assets/i18n.js',
    'assets/vendor/fflate.min.js',
    'assets/vendor/fflate.LICENSE.txt',
    'assets/toolbox.css',
    'assets/app.css',
    'assets/app-base-layers.css',
    'assets/pwa/favicon-32.png',
  ]) {
    assert.ok(existsSync(join(dist, rel)), `missing dist/${rel}`);
  }
  assert.equal(readFileSync(join(dist, 'CNAME'), 'utf8').trim(), 'tools.chuantu.de');

  for (const page of ['tools/index.html', 'tool/index.html']) {
    const html = readFileSync(join(dist, page), 'utf8');
    assert.doesNotMatch(html, /https?:\/\/(?!(?:[a-z0-9-]+\.)?chuantu\.de(?:[\/"']))/i, `${page} contains unexpected external origin`);
    assert.doesNotMatch(html, /\/api\//, `${page} contains API path`);
    assert.match(html, /\.\.\/assets\/tool\.js\?v=[a-f0-9]{8}/);
    assert.match(html, /\.\.\/assets\/toolbox\.css\?v=[a-f0-9]{8}/);
    if (page === 'tool/index.html') assert.match(html, /\.\.\/assets\/vendor\/fflate\.min\.js\?v=[a-f0-9]{8}/);
  }

  const sitemap = readFileSync(join(dist, 'sitemap.xml'), 'utf8');
  for (const id of tools) assert.ok(sitemap.includes(`/tool/?t=${id}`), `sitemap missing ${id}`);
  assert.ok(sitemap.includes('https://tools.chuantu.de/tools/'));
});

test('all 11 language dictionaries are valid and trimmed to toolbox copy', () => {
  const dir = join(root, 'src/assets/i18n');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  assert.equal(files.length, 11);
  for (const file of files) {
    const dict = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    const count = Object.keys(dict).length;
    assert.ok(count >= 250 && count <= 800, `${file} has unexpected key count ${count}`);
    for (const [k, v] of Object.entries(dict)) {
      assert.equal(typeof v, 'string', `${file} ${k} not string`);
      assert.ok(v.trim().length > 0, `${file} ${k} empty`);
    }
  }
});