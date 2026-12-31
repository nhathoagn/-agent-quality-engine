import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import extension from '../extensions/agent-quality-engine.mjs';

const cwd = fileURLToPath(new URL('..', import.meta.url));
delete process.env.AQE_RUN;
function run(script, args, input, token) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd, input, encoding: 'utf8', env: { ...process.env, AQE_PROBE: token ?? '', AQE_RUN: '' },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  return result.stdout;
}

test('only opted-in adapters emit structural metadata; no raw IDs, tool arguments or decisions', t => {
  const { token, file } = JSON.parse(run('cli.mjs', ['probe']));
  t.after(() => unlinkSync(file));
  const secret = 'PRIVATE_value';
  const agy = JSON.stringify({ toolCall: { name: 'run_command', id: secret, args: { CommandLine: secret } } });
  const claude = JSON.stringify({ hook_event_name: 'PostToolUseFailure', tool_name: secret, session_id: secret, error: secret });
  for (const [host, args, input, key] of [
    ['agy', ['pre'], agy, undefined], ['agy', ['pre'], agy, '../bad'],
    ['agy', ['pre'], '{', token], ['claude', [], 'null', token],
    ['claude', [], JSON.stringify({ hook_event_name: secret }), token],
    ['agy', ['pre'], agy, token], ['agy', ['post'], JSON.stringify({ toolCall: { args: { CommandLine: secret } } }), token],
    ['claude', [], claude, token],
  ]) assert.equal(run(`adapters/${host}/hook.mjs`, args, input, key), '');
  const old = process.env.AQE_PROBE;
  t.after(() => { if (old === undefined) delete process.env.AQE_PROBE; else process.env.AQE_PROBE = old; });
  process.env.AQE_PROBE = token;
  const handlers = new Map();
  extension({ on: (event, fn) => handlers.set(event, fn) });
  assert.equal(handlers.get('tool_result')({ toolName: 'bash', toolCallId: secret, isError: true, content: secret }), undefined);
  const text = readFileSync(file, 'utf8');
  assert.ok(!text.includes(secret));
  const rows = text.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(rows.map(r => [r.host, r.event, r.tool]), [
    ['agy', 'pre', 'shell'], ['agy', 'post', 'shell'], ['claude', 'PostToolUseFailure', 'other'], ['omp', 'tool_result', 'shell'],
  ]);
  assert.equal(rows[0].hasToolId, true);
  assert.equal(rows[0].failed, null);
  assert.equal(rows[1].failed, null);
  assert.equal(rows[2].hasSessionId, true);
  assert.equal(rows[2].failed, true);
  assert.equal(rows[3].failed, true);
});

test('Claude resume and child boundaries stay distinct without persisting transcripts or identifiers', t => {
  const { token, file } = JSON.parse(run('cli.mjs', ['probe']));
  t.after(() => unlinkSync(file));
  const events = ['SessionStart', 'SubagentStart', 'SubagentStop', 'Stop', 'SessionEnd'];
  for (const event of events) {
    const input = {
      hook_event_name: event, session_id: 'PRIVATE_session', agent_id: 'PRIVATE_child',
      agent_transcript_path: 'PRIVATE_path', source: 'resume', reason: 'PRIVATE_reason',
    };
    assert.equal(run('adapters/claude/hook.mjs', [], JSON.stringify(input), token), '');
  }
  const text = readFileSync(file, 'utf8');
  assert.ok(!text.includes('PRIVATE'));
  const rows = text.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(rows.map(row => row.event), events);
  assert.equal(rows[0].resumed, true);
  assert.equal(rows[1].hasAgentId, true);
  assert.equal(rows[2].hasAgentId, true);
  assert.equal(rows[3].resumed, undefined);
});

test('disabled OMP probe installs no observers', () => {
  const old = process.env.AQE_PROBE;
  delete process.env.AQE_PROBE;
  try { extension({ on: () => assert.fail('unexpected observer') }); }
  finally { if (old !== undefined) process.env.AQE_PROBE = old; }
});
