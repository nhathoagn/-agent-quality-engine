import test from 'node:test';
import assert from 'node:assert/strict';
import { lockOracle, digest } from '../core/oracle.mjs';

const item = { id: 'F02', input: { status: 0 }, expected: { status: 200, rows: ['PRIVATE'] }, check: 'default', command: 'node PRIVATE' };
const requirement = { id: 'R1', source: 'CR:PRIVATE', cases: [item] };
const lock = (changes = {}) => lockOracle({ version: 1, environment: 'local', requirements: [{ ...requirement, ...changes }] });

test('oracle binds source, exact typed input and expected fields, never persists payloads', () => {
  const oracle = lock();
  assert.ok(!JSON.stringify(oracle).includes('PRIVATE'));
  assert.notDeepEqual(oracle, lock({ source: 'spec:other' }));
  assert.notDeepEqual(oracle, lock({ cases: [{ ...item, input: {} }] }));
  assert.notDeepEqual(oracle, lock({ cases: [{ ...item, expected: { status: 200 } }] }));
  assert.equal(digest({ b: 2, a: 1 }), digest({ a: 1, b: 2 }));
  assert.notEqual(digest(0), digest('0'));
});

test('duplicate IDs and empty assertions are invalid; uncovered requirements and conflicts remain visible', () => {
  assert.throws(() => lock({ cases: [item, item] }));
  assert.throws(() => lock({ cases: [{ ...item, expected: {} }] }));
  assert.throws(() => lockOracle({ version: 1, environment: 'local', requirements: [requirement, requirement] }));
  assert.equal(lock({ cases: [] }).requirements[0].cases.length, 0);
  assert.equal(lock({ conflict: true }).requirements[0].blocked, true);
  assert.equal(lock({ source: '' }).requirements[0].blocked, true);
});
