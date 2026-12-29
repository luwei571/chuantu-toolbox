#!/usr/bin/env node
/**
 * Public-repository safety gate.
 * Fails if files that would be published contain credentials, private hosts,
 * local absolute paths, or deployment artifacts that must never be public.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', '.wrangler']);
const TEXT_EXT = new Set([
  '', '.js', '.mjs', '.cjs', '.json', '.yml', '.yaml', '.md', '.txt', '.html', '.css', '.xml', '.toml', '.webmanifest',
]);

const RULES = [
  { name: 'cloudflare-token', re: /CLOUDFLARE_API_TOKEN|CF_API_TOKEN|cf_token\.txt|CLOUDFLARE_ACCOUNT_ID/i },
  { name: 'admin-token-or-password-file', re: /ADMIN_TOKEN|admin_password|docs\/admin_password/i },
  { name: 'github-token', re: /\bghp_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b|\bgho_[A-Za-z0-9]{20,}\b/ },
  { name: 'private-key', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'bearer-secret', re: /Authorization\s*:\s*Bearer\s+[A-Za-z0-9._-]{12,}/i },
  { name: 'private-ipv4', re: /\b(?:127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/ },
  { name: 'localhost', re: /https?:\/\/(?:localhost|127\.0\.0\.1)\b/i },
  { name: 'windows-user-path', re: /[A-Za-z]:\\Users\\[^\\\s]+/ },
  { name: 'unix-home-path', re: /\/(?:Users|home)\/[A-Za-z0-9._-]+\// },
  { name: 'wrangler-or-dev-vars', re: /wrangler\.toml|\.dev\.vars|\.wrangler\b/i },
  { name: 'internal-db-export', re: /chuantu-core-db|verify\.sqlite|prod_export|access_logs|vip_orders|album_images/i },
  { name: 'internal-api-path', re: /\/api\/admin\b|\/api\/public\/site|\/api\/auth\b|\/api\/vip\b|\/api\/images\b|\/api\/albums\b/ },
  { name: 'internal-functions-path', re: /\bfunctions\/api\b/ },
];

const FORBIDDEN_FILENAMES = [
  /^\.env(?:\.|$)/i,
  /\.dev\.vars$/i,
  /wrangler\.toml$/i,
  /\.sqlite$/i,
  /\.sql$/i,
  /password/i,
];

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

const violations = [];
const files = walk(root).filter((full) => {
  const rel = relative(root, full).replaceAll('\\', '/');
  return rel !== 'scripts/check-public-safety.mjs';
});
for (const full of files) {
  const rel = relative(root, full).replaceAll('\\', '/');
  const devInfra = rel === 'scripts/serve.mjs' || rel === 'playwright.config.mjs';
  if (FORBIDDEN_FILENAMES.some((r) => r.test(rel))) {
    violations.push(`${rel}: forbidden file name for a public repository`);
    continue;
  }
  if (!TEXT_EXT.has(extname(full).toLowerCase())) continue;
  const content = readFileSync(full, 'utf8');
  for (const rule of RULES) {
    if (devInfra && (rule.name === 'private-ipv4' || rule.name === 'localhost')) continue;
    const m = content.match(rule.re);
    if (m) {
      const line = content.slice(0, m.index).split('\n').length;
      violations.push(`${rel}:${line}: ${rule.name}`);
    }
  }
}

if (violations.length) {
  console.error('Public-safety scan failed:');
  for (const v of violations) console.error(' - ' + v);
  process.exit(1);
}
console.log(`Public-safety scan passed (${files.length} files checked).`);