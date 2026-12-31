import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { hostScenario, project } from './coordination-fixture.mjs';

for (const host of ['claude', 'omp']) test(host + ': writer exclusion, manual acknowledgement, resume and late results', t => hostScenario(t, host));

test('role split, new evidence, and project-specific budget control rework', t => {
  const { cli, cwd, register } = project(t, 'agy');
  writeFileSync(join(cwd, '.aqe.json'), JSON.stringify({ enabled: true, maxReworks: 1 }));
  const run = register();
  assert.throws(() => cli('route', run.token, { files: ['../outside.go'] }));
  const options = { files: ['PRIVATE.go'], roles: ['qa'], maxReworks: 2 };
  assert.equal(cli('route', run.token, options).maxReworks, 1);
  const initial = run.init(options);
  assert.throws(() => cli('attempt', run.token, 'rework'));
  run.offer();
  run.send('ack');
  run.result('PASS');
  assert.throws(() => run.dispatch('finish'));
  assert.throws(() => run.dispatch('offer', { role: 'qa', recipient: 'PRIVATE_coding' }));
  assert.equal(run.offer('qa').active.access, 'read');
  run.send('ack');
  run.result('FAIL', 'b'.repeat(64));
  const next = run.dispatch('rework');
  assert.notEqual(initial.activeToken, next.activeToken);
  assert.throws(() => run.dispatch('rework'));
  run.offer();
  run.send('ack');
  run.result('FAIL', 'c'.repeat(64));
  assert.throws(() => run.dispatch('rework'));
  assert.equal(run.resume().reason, 'budget');
  assert.equal(cli('history', run.token).attempts.filter(a => a.phase === 'rework').length, 1);
});

test('same ticket has distinct solo and split metrics without inflating overall or inferring missing cost', t => {
  const { cli, register } = project(t, 'claude');
  for (const roles of [[], ['qa']]) {
    const run = register();
    run.init({ roles });
    for (const role of ['coding', ...roles]) {
      run.offer(role);
      run.send('ack');
      run.result('PASS');
    }
    run.dispatch('finish');
    cli('feedback', run.token, { revision: 1, firstCheck: 'PASS', delivery: 'PASS',
      ...(roles.length ? { contextTokens: 150, reviewMinutes: 4, costMicros: 82 } : {}) });
  }
  const report = cli('baseline', 'demo');
  assert.equal(report.overall.tasks, 1);
  const groups = Object.fromEntries(report.cohorts.map(row => [row.team, row.metrics]));
  assert.equal(groups.solo.contextTokens.value, null);
  assert.equal(groups.solo.costPerDeliveryMicros, null);
  assert.equal(groups.split.contextTokens.value, 150);
  assert.equal(groups.split.reviewMinutes.value, 4);
  assert.equal(groups.split.costPerDeliveryMicros, 82);
});

test('two distinct rounds are the hard limit and blocked evidence cannot authorize another edit', t => {
  const { register } = project(t, 'omp');
  const run = register();
  run.init();
  for (const digit of ['1', '2', '3']) {
    run.offer();
    run.send('ack');
    run.result('FAIL', digit.repeat(64));
    if (digit !== '3') run.dispatch('rework');
  }
  assert.equal(run.resume().reason, 'budget');
  assert.throws(() => run.dispatch('rework'));
  const blocked = register();
  blocked.init();
  blocked.offer();
  blocked.send('ack');
  assert.equal(blocked.result('BLOCKED').reason, 'needs-review');
  assert.throws(() => blocked.offer());
  assert.throws(() => blocked.dispatch('finish'));
});

test('same failed evidence halts even with budget left; cancellation and disabled projects fail closed', t => {
  const { register, cli, cwd } = project(t, 'omp');
  const run = register();
  run.init();
  for (let i = 0; i < 2; i++) {
    if (i) run.dispatch('rework');
    run.offer();
    run.send('ack');
    run.result('FAIL');
  }
  assert.equal(run.resume().reason, 'repeated-evidence');
  assert.throws(() => run.dispatch('rework'));
  cli('stop', run.token, 'cancel');
  assert.equal(run.resume().status, 'cancel');
  writeFileSync(join(cwd, '.aqe.json'), JSON.stringify({ enabled: false }));
  assert.throws(() => register().init());
});
