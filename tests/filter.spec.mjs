import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { correlate } from '../skills/browser/correlate.mjs';

const viewport = { width: 1024, height: 768 };
const locale = 'en-US', timezoneId = 'Asia/Ho_Chi_Minh';
const scope = { role: 'guest', build: 'demo-v1', dataset: 'AB', viewport, locale, timezoneId };
const zero = { input: { status: '0' }, status: 200, rows: ['A'] };
const cases = [
  ['F01', { input: {}, status: 200, rows: ['A', 'B'] }, 'MATCH'],
  ['F02', zero, 'MATCH'],
  ['F03', { input: { status: 'abc' }, status: 400, field: 'status' }, 'MATCH'],
  ['drop-zero', zero, 'FE_REQUEST'], ['wrong-api', zero, 'API'],
  ['selector', zero, 'SELECTOR'], ['old-build', zero, 'STALE'],
];

test('React request, Go response and rendered list are checked independently', { timeout: 90000 }, async t => {
  const cwd = fileURLToPath(new URL('./filter/', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'aqe-filter-'));
  const exe = join(dir, 'filter' + (process.platform === 'win32' ? '.exe' : ''));
  const env = { ...process.env, GOWORK: 'off', GOPROXY: 'off', GOTOOLCHAIN: 'local', GOFLAGS: '' };
  let server;
  t.after(async () => {
    if (server && server.exitCode === null && !server.signalCode) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
    rmSync(dir, { recursive: true, force: true });
  });
  execFileSync('go', ['build', '-o', exe, '.'], { cwd, env, timeout: 60000 });
  server = spawn(exe, [], { cwd, env, stdio: ['ignore', 'pipe', 'inherit'] });
  const [origin] = await once(createInterface({ input: server.stdout }), 'line', { signal: AbortSignal.timeout(5000) });
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const urls = ['/react.js', '/dom.js', '/app.js', '/api', '/api?status=0', '/api?status=abc', '/wrong?status=0',
    ...cases.map(([id]) => '/' + id)].map(path => origin + path);
  const plan = cases.map(([id, expected]) => ({
    id, expected, url: origin + '/' + id, label: 'Results', endpoints: [origin + '/api', origin + '/wrong'],
  }));
  const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
  const observations = JSON.parse(execFileSync(process.execPath, [cli, 'browser-filter'], {
    input: JSON.stringify({ urls, scope, cases: plan }), encoding: 'utf8', timeout: 30000,
  }));
  assert.deepEqual(observations, cases.map(([id, , finding]) => ({ id, finding })));
});

test('stale or missing context prevents attribution, incorrect rendering is separate from API failure', () => {
  const sample = { ui: scope, api: { ...scope }, request: zero.input, displayed: 'Status: 0',
    response: { status: 200, rows: ['A'] }, rendered: { rows: ['B'] } };
  assert.equal(correlate({ scope, expected: zero, observation: sample }).finding, 'FE_RENDER');
  for (const field of Object.keys(scope)) {
    const observation = structuredClone(sample);
    delete observation.api[field];
    assert.equal(correlate({ scope, expected: zero, observation }).finding, 'STALE');
  }
});
