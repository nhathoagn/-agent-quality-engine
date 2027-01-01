import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const hook = fileURLToPath(new URL('../adapters/claude/hook.mjs', import.meta.url));
function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'aqe-store-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cwd = join(home, 'repo');
  mkdirSync(cwd);
  const env = { ...process.env, HOME: home, USERPROFILE: home, AQE_PROBE: '', AQE_RUN: '' };
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8', stdio: 'pipe' }));
  return { home, cwd, env, run };
}

test('a home alias shares history but a redirected store is rejected', t => {
  const { home, run, env } = setup(t);
  const alias = join(home, 'alias');
  const target = join(home, 'target');
  mkdirSync(target);
  symlinkSync(target, alias, 'junction');
  env.HOME = env.USERPROFILE = alias;
  const { token } = run('start');
  env.HOME = env.USERPROFILE = target;
  assert.equal(run('history', token).status, 'open');
  const redirected = join(home, 'redirected');
  mkdirSync(redirected);
  symlinkSync(join(target, '.aqe'), join(redirected, '.aqe'), 'junction');
  env.HOME = env.USERPROFILE = redirected;
  assert.throws(() => run('history', token));
  assert.throws(() => run('start'));
});

test('immutable attempts isolate retries, rework, duplicate writers, late completion and cancellation', async t => {
  const { run, env, cwd } = setup(t);
  const start = run('start', 'PRIVATE_TICKET');
  const after = run('attempt', start.token, 'after');
  const retry = run('attempt', after.token, 'retry');
  const rework = run('attempt', retry.token, 'rework');
  assert.equal(rework.parentId, retry.attemptId);
  const emit = (token, tool) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [hook], { cwd, env: { ...env, AQE_RUN: token } });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(Error('hook failed')));
    child.stdin.end(JSON.stringify({ hook_event_name: 'PostToolUse', session_id: 'PRIVATE_SESSION', tool_name: 'Edit', tool_use_id: tool }));
  });
  await Promise.all([emit(after.token, 'a'), emit(after.token, 'a'), emit(after.token, 'b'), emit(retry.token, 'a')]);
  run('stop', rework.token, 'cancel');
  await emit(after.token, 'late');
  const data = run('history', start.token);
  assert.equal(data.status, 'cancel');
  assert.deepEqual(data.attempts.map(a => a.phase), ['before', 'after', 'retry', 'rework']);
  assert.deepEqual(data.attempts.map(a => a.events.length), [0, 2, 1, 0]);
  assert.ok(!JSON.stringify(data).includes('PRIVATE'));
  assert.throws(() => run('attempt', rework.token, 'retry'));
  assert.throws(() => run('history', '../bad'));
});

test('expiry prevents observation and explicit pruning preserves active runs', t => {
  const { home, run } = setup(t);
  const expired = run('start');
  const name = readdirSync(home, { recursive: true }).find(f => f.endsWith('run.json'));
  const file = join(home, name);
  const data = JSON.parse(readFileSync(file));
  writeFileSync(file, JSON.stringify({ ...data, expiresAt: Date.now() - 1 }));
  const active = run('start');
  assert.throws(() => run('history', expired.token));
  assert.deepEqual(run('prune'), { removed: 1 });
  assert.deepEqual(run('prune'), { removed: 0 });
  assert.equal(run('history', active.token).status, 'open');
});

test('different worktrees do not share runs; incomplete writes stay invisible and unsupported versions are rejected', t => {
  const { home, cwd, run } = setup(t);
  const first = run('start', 'same');
  const second = run('start', 'same');
  assert.equal(first.taskId, second.taskId);
  assert.notEqual(first.runId, second.runId);
  const other = join(home, 'other');
  mkdirSync(other);
  assert.throws(() => execFileSync(process.execPath, [cli, 'history', first.token], {
    cwd: other, env: { ...process.env, HOME: home, USERPROFILE: home }, stdio: 'pipe',
  }));
  const files = readdirSync(home, { recursive: true }).filter(f => f.endsWith('run.json'));
  assert.equal(files.length, 2);
  for (const name of files) writeFileSync(join(home, name + '.tmp'), '{');
  assert.equal(run('history', first.token).attempts.length, 1);
  for (const name of files) {
    const file = join(home, name);
    const data = JSON.parse(readFileSync(file));
    writeFileSync(file, JSON.stringify({ ...data, version: 99, secret: 'PRIVATE' }));
  }
  assert.throws(() => run('history', first.token), err => !err.stderr.toString().includes('PRIVATE'));
});
