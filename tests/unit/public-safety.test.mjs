import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

test('public-safety gate passes with no secrets or private infrastructure references', () => {
  const out = execFileSync(process.execPath, ['scripts/check-public-safety.mjs'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.match(out, /Public-safety scan passed/);
});