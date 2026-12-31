import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const moduleURL = new URL('../extensions/agent-quality-engine.mjs', import.meta.url).href;
const outcomeHash = 'a'.repeat(64);

export function project(t, host) {
  const home = mkdtempSync(join(tmpdir(), 'aqe-plan-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cwd = join(home, 'work');
  mkdirSync(cwd);
  writeFileSync(join(cwd, 'PRIVATE.go'), 'package main');
  const env = { ...process.env, USERPROFILE: home, HOME: home, AQE_PROBE: '', AQE_RUN: '', AQE_HANDOFF: '' };
  const invoke = (args, input, extra) => execFileSync(process.execPath, args, {
    cwd, env: { ...env, ...extra }, input: JSON.stringify(input), encoding: 'utf8', stdio: 'pipe',
  });
  const cli = (command, key, input) => {
    const args = [join(root, 'cli.mjs'), command, key];
    if (typeof input === 'string') args.push(input);
    return JSON.parse(invoke(args, typeof input === 'string' ? undefined : input));
  };
  function register() {
    const { token } = cli('register', 'DEMO', { dataset: 'demo', host, hostVersion: '1.2.3', mode: 'manual',
      difficulty: 'medium', kind: 'fix', profile: 'go' });
    let state;
    const dispatch = (action, extra = {}) => {
      state = cli('coordinate', token, { action, revision: state?.revision, ...extra });
      return state;
    };
    const init = (options = {}) => dispatch('init', { files: ['PRIVATE.go'], ...options });
    const offer = (role = 'coding') => dispatch('offer', { role, recipient: 'PRIVATE_' + role });
    const send = (action, extra = {}) => dispatch(action, {
      handoffId: state.active?.handoffId, recipient: 'PRIVATE_' + state.active?.role, ...extra,
    });
    const result = (outcome, evidence = outcomeHash) => send('result', { outcome, evidence });
    const resume = () => cli('resume', token);
    return { token, init, dispatch, offer, send, result, resume };
  }
  function emit(activeToken, handoffId) {
    const extra = { AQE_RUN: activeToken, AQE_HANDOFF: handoffId };
    if (host === 'omp') return invoke(['--input-type=module', '-e',
      "import activate from '" + moduleURL + "'; activate({on(event,cb){if(event==='tool_call')cb({toolName:'edit',toolCallId:'call'}, {cwd:process.cwd()})}})"], {}, extra);
    return invoke([join(root, 'adapters', host, 'hook.mjs'), 'pre'], host === 'agy' ?
      { cwd, toolCall: { name: 'edit_file', id: 'call' } } : { cwd, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_use_id: 'call' }, extra);
  }
  return { cli, register, emit, cwd };
}

export function hostScenario(t, host) {
  const { register, cli, emit } = project(t, host);
  const run = register();
  const initial = run.init();
  assert.deepEqual(initial.plan.roles, ['coding']);
  assert.equal(initial.plan.dispatch, 'manual');
  assert.throws(() => run.dispatch('offer', { role: 'qa', recipient: 'reader' }));
  const { active, activeToken } = run.offer();
  assert.throws(() => run.result('PASS'));
  assert.throws(() => run.send('ack', { recipient: 'wrong' }));
  assert.throws(() => run.send('ack', { hostVersion: '1.2.4' }));
  const accepted = run.send('ack');
  assert.deepEqual(run.resume(), accepted);
  assert.ok(!JSON.stringify(accepted).includes('PRIVATE'));
  const competing = register();
  competing.init();
  assert.throws(() => competing.offer());
  assert.equal(emit(activeToken, active.handoffId), '');
  assert.equal(emit(activeToken, 'a'.repeat(32)), '');
  const events = cli('history', run.token).attempts.flatMap(a => a.events);
  assert.deepEqual(events.map(e => [e.host, e.handoffId, e.kind]), [[host, active.handoffId, 'tool.start']]);
  assert.throws(() => run.send('result', { outcome: 'PASS', evidence: outcomeHash, revision: initial.revision }));
  assert.equal(run.dispatch('cancel').status, 'cancel');
  assert.throws(() => run.send('result', { handoffId: active.handoffId, outcome: 'PASS', evidence: outcomeHash }));
  assert.equal(run.resume().status, 'cancel');
  competing.offer();
  competing.send('ack');
  competing.result('PASS');
  assert.equal(competing.dispatch('finish').status, 'done');
  assert.equal(cli('history', competing.token).status, 'done');
}
