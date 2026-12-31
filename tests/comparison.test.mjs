import assert from 'node:assert/strict';
import test from 'node:test';
import { compare, validateGroups } from '../core/comparison.mjs';

const registration = {
  host: 'agy', hostVersion: '1.2.3', mode: 'native', profile: 'go', kind: 'fix', difficulty: 'low',
  modelId: 'model-v1', dataset: 'demo',
};
const conditions = {
  skills: 'go-v1', tools: 'go-test', permissions: 'local', revision: 'base', input: 'set-1', environment: 'local',
};
const scope = { ...registration, ...conditions };
const day = 86400000;
const id = n => n.toString(16).padStart(32, '0');

function trial(size = 30) {
  const groups = { control: [], candidate: [] };
  const runs = [];
  for (const arm of Object.keys(groups)) {
    for (let i = 0; i < size; i++) {
      const taskId = id(runs.length);
      groups[arm].push(taskId);
      runs.push({
        arm, taskId, runId: id(1000 + runs.length), status: 'done', attempts: [],
        registration: { ...registration, at: i }, conditions: { ...conditions },
        feedback: [{
          revision: 1, firstCheck: i < (arm === 'control' ? 18 : 21) ? 'PASS' : 'FAIL', delivery: 'PASS',
          reviewMinutes: 10, costMicros: 100, coverageChecked: 2, coverageTotal: 3, pending: 0,
          escapedDefects: 0, severeDefects: 0, safetyViolations: 0, closedAt: day, observedThrough: 15 * day,
        }],
      });
    }
  }
  return { groups, runs };
}

test('preregistration rejects overlap with learning, other arms, repeated tickets and malformed lists', () => {
  const groups = { control: [id(1)], candidate: [id(2)] };
  validateGroups(groups, [id(3)]);
  for (const excluded of [[id(1)], [id(2)], [id(3), id(3)], ['bad'], null]) {
    assert.throws(() => validateGroups(groups, excluded));
  }
  for (const invalid of [null, {}, { ...groups, extra: [] }, { ...groups, control: id(1) },
    { ...groups, candidate: [id(1)] }, { ...groups, control: [id(1), id(1)] }, { ...groups, control: ['A'.repeat(32)] }]) {
    assert.throws(() => validateGroups(invalid, []));
    assert.equal(compare(invalid, [], scope).eligible, false);
  }
});

test('exact 10 percentage points qualifies with 30 matched tickets, not with 31 or fewer than 30', () => {
  const { groups, runs } = trial();
  const result = compare(groups, runs, scope);
  assert.deepEqual(result.reasons, []);
  assert.equal(result.eligible, true);
  assert.equal(result.control.firstPass.numerator, 18);
  assert.equal(result.candidate.firstPass.numerator, 21);
  assert.equal(result.candidate.reopened.denominator, 30);
  for (const size of [0, 29, 31]) {
    const t = trial(size);
    assert.equal(compare(t.groups, t.runs, scope).eligible, false);
  }
  groups.candidate.push(id(100));
  runs.push({ ...runs.at(-1), taskId: id(100), runId: id(2000) });
  assert.equal(compare(groups, runs, scope).eligible, false);
});

test('every frozen dimension must be present and identical, including on additional host runs', () => {
  const { groups, runs } = trial();
  for (const key of Object.keys(scope)) {
    const partial = { ...scope };
    delete partial[key];
    for (const invalid of [partial, { ...scope, [key]: ' ' }, { ...scope, [key]: 'changed' }]) {
      assert.equal(compare(groups, runs, invalid).eligible, false, key);
    }
  }
  for (const invalid of [null, {}, { ...scope, intervention: 'change' }]) {
    assert.equal(compare(groups, runs, invalid).eligible, false);
  }
  const original = runs.at(-1);
  for (const host of ['omp', 'claude']) {
    runs.unshift({ ...original, runId: host, registration: { ...registration, at: 40, host },
      feedback: [{ ...original.feedback[0], firstCheck: 'PASS' }] });
  }
  const result = compare(groups, runs, scope);
  assert.equal(result.candidate.tasks, 30);
  assert.equal(result.candidate.firstPass.numerator, 21);
  assert.equal(result.eligible, false);
});

test('reject missing, expired, reassigned and unregistered cases even above minimum sample size', () => {
  for (const mutate of [runs => runs.pop(), runs => { runs[0].expired = true; },
    runs => { runs[0].arm = 'candidate'; }, runs => { runs[0].conditions = {}; },
    runs => runs.push({ ...runs[0], taskId: id(300), runId: id(400) })]) {
    const { groups, runs } = trial(31);
    runs[52].feedback[0].firstCheck = 'PASS';
    mutate(runs);
    assert.equal(compare(groups, runs, scope).eligible, false);
  }
});

test('latest feedback must be complete on each task, including control safety and adjudication', () => {
  for (const key of ['firstCheck', 'delivery', 'costMicros', 'reviewMinutes', 'coverageChecked', 'coverageTotal',
    'pending', 'severeDefects', 'safetyViolations', 'closedAt', 'observedThrough']) {
    const { groups, runs } = trial();
    const current = { ...runs[0].feedback[0], revision: 2 };
    delete current[key];
    runs[0].feedback.push(current);
    assert.equal(compare(groups, runs, scope).eligible, false, key);
  }
  for (const change of [{ safetyViolations: 1 }, { pending: 1 }, { observedThrough: 2 * day },
    { reopenedAt: 15 * day, reopenReason: 'unknown' }, { coverageTotal: 0, coverageChecked: 0 }]) {
    const { groups, runs } = trial();
    Object.assign(runs[0].feedback[0], change);
    assert.equal(compare(groups, runs, scope).eligible, false, JSON.stringify(change));
  }
});

test('first-pass improvement cannot offset reviewer, cost per delivery, coverage, uncertainty or safety regressions', () => {
  for (const change of [{ reviewMinutes: 11 }, { costMicros: 101 }, { delivery: 'FAIL' }, { coverageChecked: 1 },
    { firstCheck: 'UNKNOWN' }, { firstCheck: 'BLOCKED' }, { severeDefects: 1, escapedDefects: 1 }, { safetyViolations: 1 }]) {
    const { groups, runs } = trial();
    Object.assign(runs.at(-1).feedback[0], change);
    assert.equal(compare(groups, runs, scope).eligible, false, JSON.stringify(change));
  }
});
