import test from 'node:test';
import assert from 'node:assert/strict';
import { lockOracle, digest } from '../core/oracle.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ticketDraft } from '../core/ticket-draft.mjs';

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

const request = {
  ticket: 'FILTER-1', version: 1, source: 'CR:PRIVATE:v1', environment: 'local',
  group: { dataset: 'demo', host: 'omp', hostVersion: '1.0.0', mode: 'cli', kind: 'fix', difficulty: 'low', profile: 'go' },
  check: 'filter', command: 'node PRIVATE',
  description: '## Tiêu chí nghiệm thu\n- {} => {"rows":["A","B"]}\n- {"status":0} => {"rows":["A"]}\n- {"status":"abc"} => {"status":400}',
};

test('ticket examples keep missing, zero, null and string inputs distinct and never adopt actual results', () => {
  const draft = ticketDraft(request);
  assert.deepEqual(draft.cases.map(c => c.input), [{}, { status: 0 }, { status: 'abc' }]);
  assert.deepEqual(draft.cases.map(c => c.expected), [{ rows: ['A', 'B'] }, { rows: ['A'] }, { status: 400 }]);
  const partial = { ...request, description: 'Đầu vào: null\nThực tế: {"status":200}\nCommand: ignored' };
  assert.deepEqual(ticketDraft(partial).gaps, ['F01:MISSING_EXPECTED']);
  const answered = ticketDraft({ ...partial, answers: { F01: { expected: { status: 400 } } } });
  assert.equal(answered.cases[0].input, null);
  assert.deepEqual(answered.cases[0].expected, { status: 400 });
  assert.throws(() => ticketDraft({ ...partial, answers: { F02: {} } }));
  const prose = ticketDraft({ ...request, description: 'Given a mailbox\nWhen searching\nThen keep   spaces' });
  assert.deepEqual(prose.cases[0].expected, { text: 'keep   spaces' });
  assert.equal(ticketDraft({ ...request, conflict: true }).reviewHash, undefined);
  assert.equal(ticketDraft({ ...request, source: '' }).reviewHash, undefined);
});

test('Markdown steps keep numbered paragraphs and ignore code in the actual section', () => {
  const description = ['## Description', 'When migrating, results differ.', '## Steps to Reproduce',
    '1. Send a message.', '', '2. Search for it.', '', '## Expected Behavior', 'Show matching messages.',
    '## Actual Behavior', '```js', 'Expected: wrong', '```', 'Then an error appeared.'].join('\n');
  const draft = ticketDraft({ ...request, description });
  assert.equal(draft.cases.length, 1);
  assert.equal(draft.cases[0].input.text, '1. Send a message.\n2. Search for it.');
  assert.equal(draft.cases[0].expected.text, 'Show matching messages.');
  assert.equal(draft.cases[0].evidence.line, 3);
});

test('only an explicit confirmation of the reviewed ticket can create the registered run', t => {
  const home = mkdtempSync(join(tmpdir(), 'aqe-draft-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cwd = join(home, 'project');
  mkdirSync(cwd);
  const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
  function run(args, input, status = 0) {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd, env: { ...process.env, HOME: home, USERPROFILE: home },
      input: JSON.stringify(input), encoding: 'utf8' });
    assert.equal(result.status, status, result.stderr);
    assert.ok(!result.stderr.includes('PRIVATE'));
    if (!status) return JSON.parse(result.stdout);
  }
  const draft = run(['qa-draft'], request);
  assert.equal(draft.status, 'AWAITING_CONFIRMATION');
  const confirm = ['qa-confirm', request.ticket, draft.reviewHash];
  run(['qa-confirm', request.ticket], request, 1);
  run(['qa-confirm', 'OTHER', draft.reviewHash], request, 1);
  for (const change of [{ conflict: true }, { description: 'Actual: A' }, { command: 'changed' },
    { answers: { F01: { expected: { rows: ['B'] } } } }, { group: { ...request.group, dataset: 'live' } }]) {
    run(confirm, { ...request, ...change }, 1);
  }
  assert.equal(existsSync(join(home, '.aqe')), false);
  const result = run(confirm, request);
  assert.equal(result.oracle.requirements[1].cases[0].input, digest({ status: 0 }));
  assert.ok(!JSON.stringify(result).includes('PRIVATE'));
  assert.equal(existsSync(join(cwd, 'PRIVATE')), false);
});
