import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { digest, lockOracle } from '../core/oracle.mjs';
import { evaluate, capture } from '../core/verdict.mjs';

const expected = { status: 200, rows: ['A'] };
const example = { id: 'F02', input: { status: 0 }, expected, check: 'default', command: 'node --check check.js' };
const requirement = { id: 'R1', source: 'CR:filter', cases: [example] };
const spec = { version: 1, environment: 'local', requirements: [requirement] };
const oracle = lockOracle(spec);
const actual = { id: 'F02', input: example.input, kind: 'real', actual: expected };
const input = { environment: 'local', build: 'rev', results: [actual] };
const snapshot = { revision: 'rev', checks: { default: { valid: true, command: digest(example.command), id: 'check' } } };
const evidence = (item, extra = {}) => capture(oracle, { ...input, results: [item], ...extra }, snapshot);

test('execution, data, coverage, approval and retry are separate decisions', () => {
  const pass = evidence(actual);
  const fail = evidence({ ...actual, actual: { status: 200, rows: ['A', 'B'] } });
  assert.equal(evaluate(oracle, [pass], true).verdict, 'PASS');
  assert.equal(evaluate(oracle, [pass], false).verdict, 'BLOCKED');
  assert.equal(evaluate(oracle, [fail], true).verdict, 'FAIL');
  assert.equal(evaluate(oracle, [fail, pass], true).verdict, 'UNKNOWN');
  assert.equal(evaluate(oracle, [fail, pass], true).coverage.checked, 0);
  for (const change of [{ kind: 'mock' }, { kind: 'skip' }, { input: {} }, { actual: { status: 200 } }]) {
    assert.equal(evaluate(oracle, [evidence({ ...actual, ...change })], true).verdict, 'UNKNOWN');
  }
  for (const change of [{ environment: 'other' }, { build: 'stale' }, { results: [] }]) {
    assert.equal(evaluate(oracle, [evidence(actual, change)], true).verdict, 'UNKNOWN');
  }
  for (const change of [{ cases: [] }, { conflict: true }]) {
    const locked = lockOracle({ ...spec, requirements: [{ ...requirement, ...change }] });
    assert.equal(evaluate(locked, [], true).verdict, change.conflict ? 'BLOCKED' : 'UNKNOWN');
  }
  assert.throws(() => evidence(actual, { results: [actual, actual] }));
});

test('boundary, permission and transition cases all matter even when the HTTP status matches', () => {
  const cases = [
    { ...example, id: 'limit', input: { value: 0 }, expected: { accepted: true } },
    { ...example, id: 'rights', input: { role: 'guest' }, expected: { status: 403, changed: false } },
    { ...example, id: 'state', input: { state: 'closed' }, expected: { next: 'closed' } },
  ];
  const matrix = lockOracle({ ...spec, requirements: [{ ...requirement, cases }] });
  const results = cases.map(c => ({ id: c.id, input: c.input, kind: 'real', actual: c.expected }));
  const decide = () => evaluate(matrix, [capture(matrix, { ...input, results }, snapshot)], true);
  assert.equal(decide().verdict, 'PASS');
  results[1].actual = { status: 403, changed: true };
  assert.equal(decide().verdict, 'FAIL');
  results.pop();
  assert.equal(decide().coverage.checked, 0);
  assert.equal(decide().requirements[0].cases[2].outcome, 'UNKNOWN');
});

test('CLI reads real guard receipt without touching it, rejects wrong command, changed workspace and stale approval', t => {
  const home = mkdtempSync(join(tmpdir(), 'aqe-verdict-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cwd = join(home, 'repo');
  mkdirSync(cwd);
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const opts = { cwd, env, stdio: 'pipe', encoding: 'utf8' };
  const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
  const guard = fileURLToPath(new URL('../../evidence-guard/scripts/guard.mjs', import.meta.url));
  const run = (args, body) => JSON.parse(execFileSync(process.execPath, [cli, ...args], { ...opts, input: JSON.stringify(body) }));
  execFileSync('git', ['init', '--quiet'], opts);
  const source = join(cwd, 'check.js');
  writeFileSync(source, 'const status = 200;');
  execFileSync('git', ['update-index', '--add', 'check.js'], opts);
  const group = { dataset: 'demo', host: 'agy', mode: 'manual', hostVersion: '1.6.5', kind: 'fix', difficulty: 'medium', profile: 'go' };
  const { token } = run(['register', 'demo'], { ...group, oracle: spec });
  assert.throws(() => run(['qa-begin', token]));
  function begin(phase) {
    const next = run(['attempt', token, phase]);
    const { revision } = run(['qa-begin', next.token]);
    assert.ok(revision);
    return { token: next.token, data: { ...input, build: revision } };
  }
  const wrong = begin('after');
  execFileSync(process.execPath, [guard, 'verify', '--', 'node', '--version'], opts);
  assert.equal(run(['qa-capture', wrong.token], wrong.data).observed, 'UNKNOWN');
  const changed = begin('retry');
  writeFileSync(source, 'const status = 201;');
  execFileSync(process.execPath, [guard, 'verify', '--', 'node', '--check', 'check.js'], opts);
  assert.equal(run(['qa-capture', changed.token], changed.data).observed, 'UNKNOWN');
  const stale = begin('retry');
  assert.equal(run(['qa-capture', stale.token], stale.data).observed, 'UNKNOWN');
  const last = begin('rework');
  execFileSync(process.execPath, [guard, 'verify', '--', 'node', '--check', 'check.js'], opts);
  const receipt = join(cwd, '.git', 'evidence-guard.json');
  const before = readFileSync(receipt, 'utf8');
  const result = run(['qa-capture', last.token], { ...last.data, results: [{ ...actual, actual: { status: 200, rows: ['PRIVATE'] } }] });
  assert.equal(result.observed, 'FAIL');
  assert.ok(!JSON.stringify(result).includes('PRIVATE'));
  assert.throws(() => run(['qa-capture', last.token], last.data));
  run(['stop', last.token]);
  const review = () => run(['qa-review', last.token], { actor: 'dev', reviewer: 'qa' });
  const draft = review();
  assert.equal(draft.verified, false);
  assert.throws(() => run(['qa-review', wrong.token], { actor: 'dev', reviewer: 'qa' }));
  assert.throws(() => run(['qa-status', last.token]));
  assert.equal(draft.observed, 'FAIL');
  assert.equal(draft.verdict, 'BLOCKED');
  assert.ok(draft.message);
  assert.equal(readFileSync(receipt, 'utf8'), before);
  writeFileSync(source, 'const status = 202;');
  assert.equal(review().observed, 'UNKNOWN');
});
