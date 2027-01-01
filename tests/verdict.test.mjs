import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inspectArtifact } from '../adapters/artifact.mjs';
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

test('release pin checks bytes without retaining the target or accepting a version as a commit', t => {
  const home = mkdtempSync(join(tmpdir(), 'aqe-release-'));
  const previous = process.env.AQE_ARTIFACT_TARGET;
  t.after(() => {
    rmSync(home, { recursive: true, force: true });
    if (previous === undefined) delete process.env.AQE_ARTIFACT_TARGET;
    else process.env.AQE_ARTIFACT_TARGET = previous;
  });
  const target = join(home, 'PRIVATE');
  const artifact = { kind: 'release', sha256: createHash('sha256').update('original').digest('hex'), commit: 'a'.repeat(40) };
  for (const bad of [undefined, null, '', ' ', NaN, -1, 0, 'v1.0.0', 'abcd']) {
    assert.throws(() => lockOracle({ ...spec, artifact: { ...artifact, commit: bad } }));
    assert.throws(() => lockOracle({ ...spec, artifact: { ...artifact, sha256: bad } }));
  }
  process.env.AQE_ARTIFACT_TARGET = target;
  assert.equal(inspectArtifact(artifact).status, 'UNAVAILABLE');
  writeFileSync(target, 'different');
  assert.equal(inspectArtifact(artifact).status, 'DIGEST_MISMATCH');
  writeFileSync(target, 'original');
  const proof = inspectArtifact(artifact);
  assert.equal(proof.identity, artifact.sha256);
  assert.ok(!JSON.stringify(proof).includes('PRIVATE'));
});

test('mismatched build preserves business differences without granting coverage or approval', () => {
  const artifact = { kind: 'docker', sha256: 'a'.repeat(64), commit: 'b'.repeat(40) };
  const locked = lockOracle({ ...spec, artifact });
  const data = { ...input, build: artifact.commit, results: [{ ...actual, actual: { status: 200, rows: ['PRIVATE'] } }] };
  function compare(status, changes = {}, checks = snapshot.checks) {
    const result = capture(locked, { ...data, ...changes }, { ...snapshot, checks, artifact: status });
    assert.ok(!JSON.stringify(result).includes('PRIVATE'));
    return evaluate(locked, [result], true);
  }
  for (const status of ['UNAVAILABLE', 'CHANGED', 'SOURCE_MISMATCH', 'DIGEST_MISMATCH', undefined]) {
    const result = compare(status);
    assert.equal(result.business, 'FAIL');
    assert.equal(result.verdict, 'UNKNOWN');
    assert.equal(result.coverage.checked, 0);
    assert.equal(result.requirements[0].cases[0].execution, true);
  }
  assert.equal(compare('MATCH', { build: snapshot.revision }).observed, 'UNKNOWN');
  assert.equal(compare('MATCH', {}, {}).observed, 'UNKNOWN');
  assert.equal(compare('MATCH', { results: [{ ...actual, kind: 'mock' }] }).business, 'UNKNOWN');
  assert.equal(compare('MATCH').verdict, 'FAIL');
  assert.equal(compare('MATCH', { results: [actual] }).verdict, 'PASS');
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
  const ticket = () => run(['qa-report', last.token, 'json', 'demo']);
  const report = ticket();
  assert.equal(report.verified, false);
  assert.equal(report.approvalStatus, 'UNSIGNED');
  assert.equal(report.business, 'FAIL');
  assert.equal(report.verdict, 'BLOCKED');
  assert.equal(report.requirements[0].cases[0].assertions.find(a => a.name === 'rows').status, 'FAIL');
  const compare = (before, after) => run(['qa-compare', 'json'], { before, after });
  const passing = structuredClone(report);
  const row = passing.requirements[0].cases[0];
  row.outcome = 'PASS';
  for (const check of row.assertions) check.status = 'PASS';
  assert.equal(compare(report, passing).counts.improved, 1);
  assert.equal(compare(passing, report).counts.regressed, 1);
  assert.throws(() => compare(report, { ...passing, dataset: 'live' }));
  assert.throws(() => compare(report, { ...passing, oracleVersion: 2 }));
  row.retryConflict = true;
  assert.equal(compare(report, passing).counts.unknown, 1);
  row.retryConflict = false;
  row.inputHash = digest('different');
  assert.equal(compare(report, passing).counts.changed, 1);
  row.id = 'F03';
  assert.deepEqual(compare(report, passing).cases.map(c => c.state), ['missing', 'added']);
  assert.deepEqual(report.attempts.map(a => a.phase), ['before', 'after', 'retry', 'retry', 'rework']);
  assert.throws(() => run(['qa-report', last.token, 'json', 'different']));
  assert.throws(() => run(['qa-report', wrong.token, 'json']));
  assert.throws(() => run(['qa-report', last.token, 'html']));
  assert.notEqual(run(['qa-report', last.token, 'json']).ticket, 'demo');
  run(['feedback', token], { revision: 1, firstCheck: 'UNKNOWN', delivery: 'PASS' });
  assert.equal(ticket().selfReported.delivery, 'PASS');
  assert.equal(ticket().verdict, 'BLOCKED');
  const solo = () => run(['qa-solo', last.token, 'json', 'demo']);
  const { solo: summary, ...official } = solo();
  assert.deepEqual(official, ticket());
  assert.deepEqual(summary, { result: 'FAIL', action: 'FIX', failed: ['F02'], unresolved: [] });
  assert.throws(() => run(['qa-solo', last.token, 'json', 'different']));
  assert.throws(() => run(['qa-solo', wrong.token]));
  assert.throws(() => run(['qa-status', last.token]));
  const soloMd = execFileSync(process.execPath, [cli, 'qa-solo', last.token], opts);
  assert.match(soloMd, /Tự kiểm: FAIL/);
  assert.match(soloMd, /Không thay thế phê duyệt QA độc lập/);
  assert.match(soloMd, /QA chính thức: \*\*BLOCKED\*\*/);
  const md = execFileSync(process.execPath, [cli, 'qa-report', last.token, 'md', 'demo'], opts);
  assert.ok(md.includes('| R1 | F02 |'));
  assert.match(md, /rows: FAIL/);
  for (const text of [md, soloMd, JSON.stringify(report), JSON.stringify(summary)]) {
    for (const hidden of ['PRIVATE', 'check.js', last.token, draft.message, 'actorSignature', 'dossier']) {
      assert.ok(!text.includes(hidden));
    }
  }
  assert.equal(readFileSync(receipt, 'utf8'), before);
  writeFileSync(source, 'const status = 202;');
  assert.equal(review().observed, 'UNKNOWN');
  assert.equal(ticket().approvalStatus, 'STALE_EVIDENCE');
  assert.deepEqual(solo().solo, { result: 'UNKNOWN', action: 'RERUN', failed: [], unresolved: ['F02'] });
  assert.equal(compare(report, ticket()).counts.unknown, 1);
  assert.equal(ticket().verdict, 'UNKNOWN');
});
