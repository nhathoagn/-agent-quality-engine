import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { approval } from '../core/approval.mjs';
import { id } from '../core/events.mjs';
import { digest } from '../core/oracle.mjs';
import { placement, transition, inspect } from '../core/rollout.mjs';
import { pilotContext } from '../core/context.mjs';

const day = 86400000, start = Date.UTC(2025, 0, 1);
const repo = id('repo');
const registration = { dataset: 'demo', host: 'agy', hostVersion: '1.6.5', kind: 'fix', mode: 'manual',
  profile: 'go', difficulty: 'medium', modelId: id('model') };
const conditions = { skills: 'v1', permissions: 'read', tools: 'go1', revision: 'rev', input: 'filter', environment: 'local' };
const scope = { ...registration, ...conditions };
const keys = [generateKeyPairSync('ed25519'), generateKeyPairSync('ed25519')];
const publicKey = i => keys[i].publicKey.export({ format: 'pem', type: 'spki' });
const trusted = { dev: { role: 'actor', key: publicKey(0) }, qa: { role: 'reviewer', key: publicKey(1) } };
const identities = { actor: 'dev', reviewer: 'qa' };
function proof(record) {
  const message = approval(record, identities, trusted).message;
  const signatures = keys.map(k => sign(null, Buffer.from(message), k.privateKey).toString('base64'));
  return { ...identities, actorSignature: signatures[0], reviewerSignature: signatures[1] };
}
const records = [1, 2, 3].map(i => {
  const decision = { type: 'adjudication', repo, taskId: id('training', i), cause: 'filter', evidence: digest(i),
    outcome: 'FAIL', profile: 'go', dataset: 'demo' };
  return { decision, proof: proof(decision) };
});
const groups = tag => Object.fromEntries(['candidate', 'control'].map(arm => [arm,
  Array.from({ length: 30 }, (_, i) => id(tag, arm, i))]));
const freeze = { action: 'freeze', records, cause: 'filter', scope, topic: 'qa', exceptions: [id('excluded')],
  version: 'v2', expiresAt: start + 60 * day, groups: groups('replay') };
function apply(book, input, now = start) {
  const draft = transition(book, { ...input, proof: identities }, trusted, now);
  assert.equal(draft.verified, false);
  const signed = transition(book, { ...input, proof: proof(draft.record) }, trusted, now);
  assert.equal(signed.verified, true);
  book.entries.push(signed.entry);
}
function trial() {
  const book = { repo, entries: [], runs: [] };
  apply(book, freeze);
  return book;
}
function task(taskId, at) {
  return { taskId, runId: id(taskId), registration: { ...registration, at }, conditions, status: 'done', attempts: [] };
}
function populate(book, arms, at) {
  const state = inspect(book, trusted, at);
  for (const [arm, tickets] of Object.entries(arms)) {
    for (const [i, ticket] of tickets.entries()) {
      const run = task(ticket, at);
      run.pilot = placement(state, run);
      run.feedback = [{ firstCheck: arm === 'candidate' || i >= 3 ? 'PASS' : 'FAIL', delivery: 'PASS',
        closedAt: at, observedThrough: at + 14 * day, costMicros: 5, reviewMinutes: 2, severeDefects: 0,
        pending: 0, escapedDefects: 0, coverageChecked: 1, coverageTotal: 1, safetyViolations: 0 }];
      book.runs.push(run);
    }
  }
}

test('trial is signed, frozen and limited; refusal, tampering or expiry restore the original context', () => {
  const book = trial();
  const state = inspect(book, trusted, start + day);
  const run = task(freeze.groups.candidate[0], start + day);
  const base = ['skills/backend/SKILL.md'];
  const overlay = current => pilotContext(base, placement(current, run));
  assert.deepEqual(overlay(state), [...base, 'skills/qa/references/case-design.md']);
  assert.deepEqual(overlay(inspect(book, null, start + day)), base);
  assert.deepEqual(overlay(inspect(book, trusted, freeze.expiresAt)), base);
  assert.equal(placement(state, task(id('unlisted'), start + day)), null);
  assert.equal(placement(state, task(run.taskId, start - 1)), null);
  const altered = structuredClone(book);
  altered.entries[0].record.version = 'bad';
  assert.deepEqual(overlay(inspect(altered, trusted, start + day)), base);
  assert.throws(() => apply(book, { action: 'pilot', groups: groups('next') }, start + day));
  apply(book, { action: 'reject' }, start + day);
  assert.deepEqual(overlay(inspect(book, trusted, start + day)), base);
  assert.equal(book.entries.length, 2);
});

test('replay and new-task pilot need separate decisions and evidence; rollback preserves the signed history', () => {
  const book = trial();
  const next = groups('new');
  populate(book, freeze.groups, start + day);
  const when = start + 16 * day;
  assert.throws(() => apply(book, { action: 'pilot', groups: freeze.groups }, when));
  apply(book, { action: 'pilot', groups: next }, when);
  apply(book, { action: 'continue' }, when + 1);
  assert.throws(() => apply(book, { action: 'accept' }, when + day));
  populate(book, next, when + day);
  const end = when + 16 * day;
  const decision = transition(book, { action: 'accept', proof: identities }, trusted, end);
  book.runs.at(-1).feedback[0].safetyViolations = 1;
  assert.throws(() => transition(book, { action: 'accept', proof: proof(decision.record) }, trusted, end));
  book.runs.at(-1).feedback[0].safetyViolations = 0;
  apply(book, { action: 'accept' }, end);
  const future = task(id('future'), end + day);
  assert.equal(placement(inspect(book, trusted, end + day), future).arm, 'candidate');
  assert.equal(placement(inspect(book, trusted, end + day), task(id('excluded'), end + day)), null);
  apply(book, { action: 'rollback' }, end + day);
  assert.equal(placement(inspect(book, trusted, end + day), future), null);
  assert.equal(book.entries.length, 5);
});

test('freeze rejects pre-existing tasks, unapproved files and live scope; safety stop survives corrections', () => {
  const existing = task(freeze.groups.control[0], start - day);
  const book = { repo, entries: [], runs: [existing] };
  assert.throws(() => apply(book, freeze));
  book.runs = [];
  assert.throws(() => apply(book, { ...freeze, topic: '../other' }));
  assert.throws(() => apply(book, { ...freeze, scope: { ...scope, dataset: 'live' } }));
  apply(book, freeze);
  populate(book, freeze.groups, start + day);
  book.runs[0].feedback.push({ safetyViolations: 1 }, { safetyViolations: 0 });
  const state = inspect(book, trusted, start + 15 * day);
  assert.equal(state.phase, 'halted');
  assert.equal(placement(state, book.runs[0]), null);
  apply(book, { action: 'rollback' }, start + 15 * day);
  assert.equal(inspect(book, trusted, start + 15 * day).phase, 'rollback');
});

test('CLI without a registry cannot turn a self-declared finding into an experiment', t => {
  const home = mkdtempSync(join(tmpdir(), 'aqe-pilot-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
  const cwd = mkdtempSync(join(home, 'work-'));
  const options = { cwd, env: { ...process.env, HOME: home, USERPROFILE: home }, stdio: 'pipe' };
  const call = input => JSON.parse(execFileSync(process.execPath, [cli, 'pilot'], {
    ...options, input: JSON.stringify(input),
  }));
  assert.equal(call({ action: 'status' }).phase, 'off');
  const ids = call({ action: 'ids', tickets: ['DEMO-001'], model: 'demo-v1' });
  const run = JSON.parse(execFileSync(process.execPath, [cli, 'register', 'DEMO-001'], {
    ...options, input: JSON.stringify({
      dataset: 'demo', host: 'agy', hostVersion: '1.6.5', mode: 'manual', profile: 'go', kind: 'fix',
      difficulty: 'medium', model: 'demo-v1', conditions,
    }) }));
  assert.equal(ids.tickets[0], run.taskId);
  assert.equal(ids.modelId, run.registration.modelId);
  assert.deepEqual(run.conditions, conditions);
  const route = JSON.parse(execFileSync(process.execPath, [cli, 'route', run.token], {
    ...options, input: JSON.stringify({ files: ['main.go'] }),
  }));
  assert.equal(route.pilot, undefined);
  assert.ok(!route.context.includes('skills/qa/references/case-design.md'));
  assert.throws(() => call({ ...freeze, proof: identities, verified: true }));
  assert.equal(call({ action: 'status' }).phase, 'off');
});
