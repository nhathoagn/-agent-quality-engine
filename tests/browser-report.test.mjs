import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { digest } from '../core/oracle.mjs';
import { compare } from '../skills/browser/compare.mjs';

const require = createRequire(import.meta.url);
const reporter = new URL('../skills/browser/reporter.mjs', import.meta.url).href;

test('Playwright failure details never reach reports, captured logs, runner output or temporary cache', t => {
  const dir = mkdtempSync(join(tmpdir(), 'aqe-pw-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const marker = randomUUID();
  const runner = require.resolve('playwright/test');
  writeFileSync(join(dir, 'playwright.config.mjs'), `
    import { browserConfig } from '${reporter}';
    export default browserConfig(['desktop', 'mobile'], 1);
  `);
  writeFileSync(join(dir, 'sample.spec.mjs'), `
    import { createRequire } from 'node:module';
    import { safeCheck } from '${reporter}';
    const { test } = createRequire(import.meta.url)(${JSON.stringify(runner)});
    test('same title', { annotation: [
      { type: 'case', description: 'F02' }, { type: 'input', description: 'status=0' }
    ] }, safeCheck(async retry => {
      if (!retry) {
        console.log(process.env.MARKER);
        console.error(process.env.MARKER);
        throw Error(process.env.MARKER);
      }
    }));
  `);
  const { PATH, SystemRoot, NODE_PATH } = process.env;
  const result = spawnSync(process.execPath, [join(dirname(runner), 'cli.js'), 'test'], {
    cwd: dir, encoding: 'utf8', timeout: 30000,
    env: { PATH, SystemRoot, NODE_PATH, TMP: dir, TEMP: dir, TMPDIR: dir, MARKER: marker,
      PLAYWRIGHT_TRANSFORM_CACHE_DIR: join(dir, 'cache') },
  });
  for (const output of [result.stdout, result.stderr]) assert.ok(!output.includes(marker));
  for (const item of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    assert.ok(!item.name.includes(marker));
    if (!item.isFile()) continue;
    assert.doesNotMatch(item.name, /\.(?:zip|png|jpg|webm|har)$/i);
    assert.ok(!readFileSync(join(item.parentPath, item.name)).includes(marker));
  }
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, 'passed');
  const { cases } = compare(report, report);
  assert.equal(cases.length, 2);
  assert.deepEqual(cases.map(row => row.project).sort(), [digest('desktop'), digest('mobile')].sort());
  for (const row of cases) {
    assert.equal(row.case, digest('F02'));
    assert.equal(row.input, digest('status=0'));
    assert.equal(row.state, 'flaky');
    assert.deepEqual(row.after.map(({ retry, status }) => [retry, status]), [[0, 'failed'], [1, 'passed']]);
    assert.deepEqual(row.before, row.after);
  }
});

test('stable case identity distinguishes a title rename from missing, changed input, skipped or regressed cases', () => {
  const attempt = { project: digest('desktop'), case: digest('F02'), input: digest('status=0'),
    title: digest('filter'), retry: 0, status: 'passed' };
  const run = (...attempts) => ({ version: 1, status: 'passed', attempts });
  const before = run(attempt);
  const states = (...after) => compare(before, run(...after)).cases.map(row => row.state);
  assert.deepEqual(states(), ['missing']);
  assert.deepEqual(states({ ...attempt, title: digest('new') }), ['renamed']);
  assert.deepEqual(states({ ...attempt, input: digest('status=1') }).sort(), ['added', 'missing']);
  assert.deepEqual(states({ ...attempt, status: 'skipped' }), ['unknown']);
  assert.deepEqual(states({ ...attempt, status: 'timedOut' }), ['regressed']);
  assert.throws(() => states(attempt, attempt));
  assert.throws(() => states({ ...attempt, retry: 1 }));
  assert.throws(() => states({ ...attempt, input: 'unsafe' }));
  assert.throws(() => states({ ...attempt, error: 'unsafe' }));
});
