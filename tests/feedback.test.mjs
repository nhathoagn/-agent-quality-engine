import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseFeedback } from '../core/feedback.mjs';

const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const group = { dataset: 'demo', host: 'agy', hostVersion: '1.6.5', mode: 'native', kind: 'fix', difficulty: 'medium', profile: 'go' };

test('registration is prospective, feedback is revisioned and demo never enters live reports', t => {
  const home = mkdtempSync(join(tmpdir(), 'aqe-feedback-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cwd = join(home, 'project');
  mkdirSync(cwd);
  function run(args, input, fails = false) {
    const r = spawnSync(process.execPath, [cli, ...args], {
      cwd, env: { ...process.env, HOME: home, USERPROFILE: home },
      input: JSON.stringify(input), encoding: 'utf8',
    });
    assert.ok(!(r.stderr + r.stdout).includes('PRIVATE'));
    assert.equal(r.status, fails ? 1 : 0, r.stderr);
    if (!fails) return JSON.parse(r.stdout);
  }
  run(['register', 'PRIVATE'], { ...group, firstCheck: 'PASS' }, true);
  const ordinary = run(['start', 'PRIVATE']);
  const first = { revision: 1, firstCheck: 'FAIL', reviewMinutes: 0 };
  run(['feedback', ordinary.token], first, true);
  const { token } = run(['register', 'PRIVATE'], group);
  assert.equal(run(['baseline', 'demo']).overall.unknown, 1);
  run(['attempt', token, 'rework']);
  run(['stop', token]);
  run(['feedback', token], { ...first, closedAt: '2000-01-01' }, true);
  run(['feedback', token], first);
  run(['feedback', token], first);
  run(['feedback', token], { ...first, firstCheck: 'PASS' }, true);
  run(['feedback', token], { ...first, revision: 3 }, true);
  run(['feedback', token], { ...first, revision: 2, verified: true }, true);
  run(['feedback', token], { revision: 2, firstCheck: 'PASS', delivery: 'PASS' });
  assert.deepEqual(run(['history', token]).feedback.map(f => f.firstCheck), ['FAIL', 'PASS']);
  const report = run(['baseline', 'demo']);
  assert.equal(report.overall.firstPass.numerator, 1);
  assert.equal(report.overall.rework.numerator, 1);
  assert.equal(report.overall.reviewMinutes.value, null);
  assert.equal(report.verified, null);
  assert.equal(run(['baseline']).overall.tasks, 0);
});

test('reject invalid follow-up, impossible counts, secrets and false authority', () => {
  for (const invalid of [null, { reviewMinutes: -1 }, { tokens: '9' }, { note: 'PRIVATE' },
    { firstCheck: 'OK' }, { verified: true }, { coverageTotal: 1, coverageChecked: 2 },
    { observedThrough: '2026-01-01' }, { closedAt: '2099-01-01' },
    { closedAt: '2025-01-01', observedThrough: '2024-12-31' }, { reopenReason: 'same' }]) {
    assert.throws(() => parseFeedback({ revision: 1, ...invalid }));
  }
});
