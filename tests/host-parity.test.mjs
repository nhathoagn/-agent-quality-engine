import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));
const omp = new URL('../extensions/agent-quality-engine.mjs', import.meta.url).href;

test('all three transports isolate identical IDs, preserve failed edits and never block on store errors', t => {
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
  const { token } = cli('start');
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
