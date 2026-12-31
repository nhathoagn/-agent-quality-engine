import assert from 'node:assert/strict';
import test from 'node:test';
import { report } from '../core/report.mjs';

function item(n, feedback, host = 'agy') {
  return {
    taskId: String(n), runId: 'r' + n, status: 'done', attempts: [{ phase: 'before' }],
    registration: { at: n, dataset: 'live', host, hostVersion: '1.0.0', mode: 'native', kind: 'fix', profile: 'go', difficulty: 'low' },
    feedback: feedback ? [feedback] : [],
  };
}

test('all eligible tasks stay in the denominator including missing, blocked and cancelled', () => {
  const rows = Array.from({ length: 100 }, (_, i) => item(i, i < 65 ? { firstCheck: i < 60 ? 'PASS' : 'FAIL' } : null));
  rows[99].status = 'cancel';
  const { overall } = report(rows);
  assert.equal(overall.firstPass.value, 0.6);
  assert.equal(overall.decidedFirstPass.value, 60 / 65);
  assert.equal(overall.unknown, 35);
  assert.equal(overall.cancelled, 1);
  assert.equal(overall.tokens.value, null);
  assert.equal(report([]).overall.firstPass.value, null);
});

test('one task across roles and hosts, no cherry-picking later success, no cross-mode merging', () => {
  const a = item(1, { firstCheck: 'BLOCKED' });
  const b = item(1, { firstCheck: 'PASS' }, 'omp');
  b.registration.at = 2;
  const c = item(2, { firstCheck: 'FAIL' });
  c.registration.mode = 'manual';
  a.attempts.push({ phase: 'retry' }, { phase: 'rework' });
  const result = report([b, c, a]);
  assert.equal(result.overall.tasks, 2);
  assert.equal(result.overall.firstPass.value, 0);
  assert.equal(result.overall.blocked, 1);
  assert.equal(result.cohorts.length, 3);
  assert.equal(result.overall.retry.numerator, 1);
  assert.equal(result.overall.rework.numerator, 1);
});

test('cost includes failed work, disputed findings exclude pending, missing cost is not zero', () => {
  const rows = [
    item(1, { firstCheck: 'PASS', delivery: 'PASS', costMicros: 500, confirmed: 2, rejected: 1, pending: 5 }),
    item(2, { firstCheck: 'FAIL', delivery: 'FAIL', costMicros: 100, confirmed: 1, rejected: 0, pending: 0 }),
  ];
  const { overall } = report(rows);
  assert.equal(overall.costPerDeliveryMicros, 600);
  assert.equal(overall.falsePositive.value, 0.25);
  assert.equal(overall.pending.numerator, 5);
  assert.equal(report([...rows, item(3, {})]).overall.costPerDeliveryMicros, null);
});

test('only fully observed tickets enter the 14 day denominator; different CR does not count', () => {
  const closedAt = Date.UTC(2025, 0, 1);
  const day = 86400000;
  const data = ['same', 'other', 'same', 'same'].map((reason, i) => item(i, {
    closedAt, observedThrough: closedAt + [14, 14, 13, 16][i] * day,
    reopenedAt: closedAt + (i === 3 ? 15 : 2) * day, reopenReason: reason,
    reviewMinutes: i, coverageChecked: 2, coverageTotal: 3, tokens: 0,
  }));
  const { overall } = report(data);
  assert.deepEqual(overall.reopened, { numerator: 1, denominator: 3, value: 1 / 3 });
  assert.equal(overall.reviewMinutes.value, 1.5);
  assert.equal(overall.coverage.value, 2 / 3);
  assert.equal(overall.tokens.value, 0);
});
