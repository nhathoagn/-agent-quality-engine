import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));
const omp = new URL('../extensions/agent-quality-engine.mjs', import.meta.url).href;

function workspace(t) {
  const home = mkdtempSync(join(tmpdir(), 'aqe-hosts-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cwd = join(home, 'project');
  mkdirSync(cwd);
  function send(argv, token = '', input = {}) {
    const result = spawnSync(process.execPath, argv, {
      cwd, input: JSON.stringify(input), encoding: 'utf8',
      env: { ...process.env, HOME: home, USERPROFILE: home, AQE_RUN: token, AQE_PROBE: '' },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!result.stderr.includes('PRIVATE'));
    return result.stdout;
  }
  const cli = (...args) => JSON.parse(send([join(root, 'cli.mjs'), ...args]));
  return { cwd, cli, send, token: cli('start').token };
}

test('OMP links children, restores history and distinguishes blocked, missing and failed outcomes', t => {
  const { cli, send, token } = workspace(t);
  send(['--input-type=module', '-e', `
    import activate from '${omp}';
    const handlers = new Map();
    activate({ on: (name, fn) => handlers.set(name, fn) });
    function session(id, parent, messages = []) {
      const ctx = {
        cwd: process.cwd(),
        agent: { kind: parent ? 'sub' : 'main', id, parentId: parent },
        sessionManager: {
          getSessionId: () => 'PRIVATE_session_' + id, getSessionFile: () => '/PRIVATE/' + id,
          getHeader: () => ({ parentSession: '/PRIVATE/' + parent }), getEntries: () => messages,
        },
      };
      const emit = (name, payload = {}) => handlers.get(name)(payload, ctx);
      emit('session_start');
      return emit;
    }
    const main = session('PRIVATE_main', null, [{ type: 'model_change' }]);
    const child = session('PRIVATE_child', 'PRIVATE_main');
    const call = { toolCallId: 'PRIVATE_call', toolName: 'bash' };
    main('tool_call', call);
    child('tool_call', call);
    child('turn_end', { toolResults: [{ ...call, isError: true,
      content: [{ type: 'text', text: 'evidence-guard: commit blocked (PRIVATE)' }] }] });
    child('agent_end', { messages: [{ role: 'assistant', stopReason: 'error' }] });
    main('tool_result', { ...call, isError: false });
    main('turn_end', { toolResults: [{ ...call, isError: true }] });
    main('agent_end', { messages: [{ role: 'assistant', stopReason: 'stop' }] });
    const resumed = session('PRIVATE_main', null, [{ type: 'message' }]);
    for (const toolCallId of [undefined, null, '', ' ', NaN, -1, 0]) resumed('tool_call', { toolCallId });
    resumed('tool_call', { ...call, toolCallId: 'PRIVATE_unfinished' });
    resumed('agent_end', { messages: [{ role: 'assistant', stopReason: 'aborted' }] });
    resumed('session_shutdown');
  `], token);
  const events = cli('history', token).attempts[0].events;
  assert.ok(!JSON.stringify(events).includes('PRIVATE'));
  const one = kind => {
    const matches = events.filter(e => e.kind === kind);
    assert.equal(matches.length, 1, kind);
    return matches[0];
  };
  const main = one('turn.end');
  const child = one('turn.error');
  assert.ok(main.agentId && child.agentId);
  assert.equal(child.parentAgentId, main.agentId);
  assert.notEqual(child.agentId, main.agentId);
  assert.equal(one('session.resume').sessionId, main.sessionId);
  assert.equal(one('turn.cancel').agentId, main.agentId);
  assert.equal(child.failed, true);
  assert.equal(one('tool.blocked').failed, true);
  assert.equal(one('tool.end').failed, false);
  assert.equal(one('tool.missing').failed, null);
  const starts = events.filter(e => e.kind === 'tool.start' && e.callId);
  assert.equal(events.filter(e => e.kind === 'tool.start' && !e.callId).length, 7);
  assert.equal(starts.length, 3);
  for (const { callId } of starts) {
    assert.ok(callId);
    assert.equal(events.filter(e => e.callId === callId).length, 2);
  }
});

test('all three transports isolate identical IDs, preserve failed edits and never block on store errors', t => {
  const { cwd, cli, send, token } = workspace(t);
  const call = { name: 'edit_file', id: 'PRIVATE_call', args: { Path: 'PRIVATE_path' } };
  const run = key => {
    for (const phase of ['pre', 'post']) {
      assert.equal(send([join(root, 'adapters/agy/hook.mjs'), phase], key, {
        cwd, sessionId: 'PRIVATE_session', toolCall: call, toolResult: { isError: true },
      }), '');
      assert.equal(send([join(root, 'adapters/claude/hook.mjs')], key, {
        cwd, session_id: 'PRIVATE_session', tool_name: 'Edit', tool_use_id: call.id,
        hook_event_name: phase === 'pre' ? 'PreToolUse' : 'PostToolUseFailure',
      }), '');
    }
    assert.equal(send(['--input-type=module', '-e', `
      import activate from '${omp}';
      activate({ on(event, cb) {
        if (['tool_call', 'tool_result'].includes(event)) {
          const output = cb({ toolName: 'edit', toolCallId: 'PRIVATE_call', isError: true },
            { cwd: process.cwd(), sessionManager: { getSessionId: () => 'PRIVATE_session' } });
          if (output !== undefined) process.exitCode = 1;
        }
      } });
    `], key), '');
  };
  run('');
  run('PRIVATE_invalid');
  assert.deepEqual(cli('history', token).attempts[0].events, []);
  run(token);
  const events = cli('history', token).attempts[0].events;
  assert.equal(new Set(events.map(e => e.callId)).size, 3);
  assert.ok(!JSON.stringify(events).includes('PRIVATE'));
  for (const host of ['agy', 'claude', 'omp']) {
    assert.deepEqual(events.filter(e => e.host === host).map(e => [e.tool, e.kind, e.failed]), [
      ['edit', 'tool.start', null], ['edit', 'tool.end', true],
    ]);
  }
});
