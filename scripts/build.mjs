import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const dist = join(root, 'dist');
const SITE = 'https://tools.chuantu.de';

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

cpSync(join(src, 'assets'), join(dist, 'assets'), { recursive: true });
cpSync(join(src, 'pages'), dist, { recursive: true });

// 本地打包 fflate（MIT）用于按 PNG 压缩级别自行编码 PNG；不引入任何外部 CDN。
const fflateDir = join(root, 'node_modules', 'fflate');
if (!existsSync(join(fflateDir, 'umd', 'index.js'))) {
  throw new Error('fflate is missing; run npm ci first');
}
mkdirSync(join(dist, 'assets', 'vendor'), { recursive: true });
cpSync(join(fflateDir, 'umd', 'index.js'), join(dist, 'assets', 'vendor', 'fflate.min.js'));
cpSync(join(fflateDir, 'LICENSE'), join(dist, 'assets', 'vendor', 'fflate.LICENSE.txt'));

const toolSource = readFileSync(join(src, 'assets', 'tool.js'), 'utf8');
const toolIds = [...toolSource.matchAll(/^\s*tool\('([a-z0-9]+)'/gm)].map((m) => m[1]);
if (toolIds.length !== 27) {
  throw new Error(`Expected 27 tools in tool.js, found ${toolIds.length}`);
}

function assetVersion(rel) {
  const file = join(dist, rel);
  return createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 8);
}

const versions = {
  'assets/app-base-layers.css': assetVersion('assets/app-base-layers.css'),
  'assets/app.css': assetVersion('assets/app.css'),
  'assets/toolbox.css': assetVersion('assets/toolbox.css'),
  'assets/i18n.js': assetVersion('assets/i18n.js'),
  'assets/vendor/fflate.min.js': assetVersion('assets/vendor/fflate.min.js'),
  'assets/tool.js': assetVersion('assets/tool.js'),
};

for (const rel of ['tools/index.html', 'tool/index.html']) {
  const file = join(dist, rel);
  let html = readFileSync(file, 'utf8');
  for (const [asset, version] of Object.entries(versions)) {
    html = html.split(`../${asset}"`).join(`../${asset}?v=${version}"`);
  }
  writeFileSync(file, html);
}

writeFileSync(join(dist, '.nojekyll'), '');
writeFileSync(join(dist, 'CNAME'), 'tools.chuantu.de\n');
writeFileSync(
  join(dist, 'robots.txt'),
  `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`,
);
writeFileSync(
  join(dist, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `  <url><loc>${SITE}/tools/</loc></url>\n` +
    toolIds.map((id) => `  <url><loc>${SITE}/tool/?t=${encodeURIComponent(id)}</loc></url>`).join('\n') +
    `\n</urlset>\n`,
);
writeFileSync(
  join(dist, 'manifest.webmanifest'),
  JSON.stringify(
    {
      name: 'Chuantu Image Toolbox',
      short_name: '图片工具箱',
      start_url: './tools/',
      display: 'standalone',
      background_color: '#f6f7fb',
      theme_color: '#5365e9',
      icons: [{ src: './assets/pwa/favicon-32.png', sizes: '32x32', type: 'image/png' }],
    },
    null,
    2,
  ) + '\n',
);

if (!existsSync(join(dist, 'tools', 'index.html')) || !existsSync(join(dist, 'tool', 'index.html'))) {
  throw new Error('Build output is incomplete');
}
console.log(`Built ${toolIds.length} tools into ${dist}`);