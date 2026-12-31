import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { route as plan } from '../core/routing.mjs';

const demo = { dataset: 'demo', host: 'agy', hostVersion: '1.6.5', mode: 'native', kind: 'fix', difficulty: 'high', profile: 'fullstack' };
const files = ['api/handlers/PRIVATE.go', 'web/PRIVATE.tsx'];
const roles = ['qa', 'backend', 'browser'];
const root = realpathSync(mkdtempSync(join(tmpdir(), 'aqe-routing-')));
after(() => rmSync(root, { recursive: true, force: true }));
writeFileSync(join(root, 'go.mod'), 'module example.invalid/routing');
writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { react: '18' } }));
for (const file of [...files, 'internal/worker.go', 'web/view.tsx', 'api/repository/items.go', 'scripts/build.ts', 'web/filter.ts']) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), file.endsWith('.go') ? 'package demo' : '');
}
const route = (registration, options) => plan(registration, options, root);

test('even a high difficulty mixed change defaults to one writer; wording skips specialist context', () => {
  const solo = route(demo, { files });
  assert.deepEqual(solo.roles, ['coding']);
  assert.ok(solo.context.includes('profiles/golang/http.md'));
  assert.ok(!solo.context.includes('skills/browser/SKILL.md'));
  const copy = route(demo, { files, roles, wording: true });
  assert.deepEqual(copy.roles, ['coding']);
  assert.deepEqual(copy.context, []);
  assert.doesNotMatch(JSON.stringify(copy), /handoff|qa\/|browser\//i);
});

test('Go profile stays isolated and selects only relevant Go references', () => {
  const plan = route({ ...demo, profile: 'go' }, { files: ['internal/worker.go', 'web/view.tsx'], roles: ['browser', 'backend'] });
  assert.deepEqual(plan.roles, ['coding', 'backend']);
  assert.ok(plan.context.includes('profiles/golang/concurrency.md'));
  assert.doesNotMatch(JSON.stringify(plan), /react|browser|http\.md|data-access|qa\//i);
});

test('fullstack narrows to affected surfaces and does not interpret server scripts as UI', () => {
  const api = route(demo, { files: ['api/repository/items.go', 'scripts/build.ts'], roles });
  assert.equal(api.profile, 'go');
  assert.deepEqual(api.roles, ['coding', 'qa', 'backend']);
  assert.ok(api.context.includes('profiles/golang/data-access.md'));
  assert.doesNotMatch(JSON.stringify(api), /browser|react|http\.md/i);
  const web = route(demo, { files: ['web/filter.ts'], roles });
  assert.equal(web.profile, 'react');
  assert.deepEqual(web.roles, ['coding', 'qa', 'browser']);
  assert.doesNotMatch(JSON.stringify(web), /golang|backend|api-contract/i);
  assert.match(web.manual.join(' '), /BLOCKED/);
});

test('mixed scope explains each requested role without disclosing paths, and preserves a zero budget', () => {
  const plan = route(demo, { files, roles, maxReworks: 0 });
  assert.equal(plan.profile, 'fullstack');
  assert.equal(plan.maxReworks, 0);
  assert.deepEqual(plan.roles, ['coding', ...roles]);
  assert.match(plan.reasons.qa, /independent/i);
  assert.match(plan.reasons.backend, /Go/);
  assert.match(plan.reasons.browser, /UI/);
  assert.ok(plan.context.includes('skills/qa/references/api-contract.md'));
  assert.ok(plan.context.includes('skills/browser/SKILL.md'));
  assert.doesNotMatch(JSON.stringify(plan), /PRIVATE/);
});

test('known versions and changed versions never inherit dispatch from registration or caller claims', () => {
  for (const [host, version] of [['agy', '1.6.5'], ['omp', '19.9.1'], ['claude', '2.1.358']]) {
    for (const hostVersion of [version, '99.0.0']) {
      const plan = route({ ...demo, host, hostVersion, dispatch: 'native' }, {
        files, roles: ['qa'], capabilities: { dispatch: true, childIds: true },
      });
      assert.equal(plan.dispatch, 'manual');
      assert.deepEqual(plan.roles, ['coding', 'qa']);
      assert.match(plan.manual.join(' '), /handoff ID/i);
      assert.match(plan.manual.join(' '), /ack/i);
      if (hostVersion !== version) assert.match(plan.manual.join(' '), /recheck/i);
    }
  }
});

test('reject live runs, absent scope, invalid role requests and out-of-policy budgets', () => {
  assert.throws(() => route({ ...demo, dataset: 'live' }, { files }));
  for (const options of [{ files: [] }, { wording: 'false' }, { roles: ['coding'] }, { roles: 'qa' }, { roles: ['qa', 'qa'] }]) {
    assert.throws(() => route(demo, { files, ...options }));
  }
  for (const maxReworks of [-1, 3, 0.5, '1', null]) assert.throws(() => route(demo, { files, maxReworks }));
});
