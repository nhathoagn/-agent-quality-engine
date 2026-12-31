import test from 'node:test';
import assert from 'node:assert/strict';
import { results } from '../profiles/golang/results.mjs';

const mapping = { id: 'F02', package: 'example.org/api', test: 'TestFilter/zero' };
const event = (Action, Test, Package = mapping.package) => JSON.stringify({ Action, Package, Test });
const run = event('run', mapping.test);
const pass = event('pass', mapping.test);
const done = event('pass');
const assess = (...events) => results(events.join('\r\n'), [mapping]);

test('matches full package and numbered subtest, ignoring output and parallel scheduling noise', () => {
  const second = { ...mapping, id: 'F03', test: `${mapping.test}#01` };
  const stream = [event('start'), event('run', 'TestFilter'), run, event('pause', mapping.test),
    event('run', second.test), event('skip', second.test), event('cont', mapping.test),
    JSON.stringify({ Action: 'output', Package: mapping.package, Output: 'PRIVATE' }),
    pass, event('pass', 'TestFilter'), done, ''].join('\n');
  const report = results(stream, [mapping, second, { ...mapping, id: 'F01', package: 'other' }]);
  assert.equal(report.passed, 1);
  assert.deepEqual(report.cases.map(c => [c.id, c.outcome]), [['F02', 'PASS'], ['F03', 'UNKNOWN'], ['F01', 'UNKNOWN']]);
  assert.ok(!JSON.stringify(report).includes('PRIVATE'));
  assert.ok(!Object.hasOwn(report, 'verdict'));
});

test('no green assessment from missing, out-of-order, duplicate, skipped or failed evidence', () => {
  for (const events of [[], [done], [event('skip')], [pass, done], [run, pass], [run, done], [pass, run, done],
    [done, run, pass], [run, run, pass, done], [run, pass, pass, done], [run, pass, done, done],
    [run, pass, event('fail')], [run, event('skip', mapping.test), done], [run, pass, done, 'PRIVATE'],
    [run, pass, event('pass', undefined, 'other')], [event('run', 'TestFilter'), event('pass', 'TestFilter'), done]]) {
    const report = assess(...events);
    assert.equal(report.passed, 0);
    assert.notEqual(report.cases[0].outcome, 'PASS');
    assert.ok(!JSON.stringify(report).includes('PRIVATE'));
  }
});

test('distinguishes test failure from a build problem and rejects ambiguous mappings', () => {
  assert.equal(assess(run, event('fail', mapping.test), event('fail')).cases[0].outcome, 'FAIL');
  const build = JSON.stringify({ Action: 'fail', Package: mapping.package, FailedBuild: 'PRIVATE' });
  assert.equal(assess(build).cases[0].outcome, 'BLOCKED');
  assert.ok(!JSON.stringify(assess(build)).includes('PRIVATE'));
  const lines = [run, pass, done].join('\n');
  assert.throws(() => results(lines, [mapping, { ...mapping, test: 'TestOther' }]));
  assert.throws(() => results(lines, [mapping, { ...mapping, id: 'F03' }]));
  assert.throws(() => results(lines, [{ ...mapping, test: '' }]));
});
