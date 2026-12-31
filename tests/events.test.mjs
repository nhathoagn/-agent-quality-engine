import assert from 'node:assert/strict';
import test from 'node:test';
import { normalize } from '../core/events.mjs';

const secret = 'PRIVATE:/path?token=1234';
const input = { sessionId: secret, toolId: secret, agentId: secret, tool: secret, failed: secret, body: secret };

test('event allowlist removes host payloads and never treats preflight as a result', () => {
  const before = normalize('agy', 'pre', input);
  assert.equal(before.kind, 'tool.start');
  assert.equal(before.failed, null);
  assert.equal(before.tool, 'other');
  assert.ok(!JSON.stringify(before).includes(secret));
  assert.equal(normalize('agy', secret, input), undefined);
  assert.equal(normalize(secret, 'pre', input), undefined);
  assert.equal(normalize('claude', 'SessionStart', { resumed: true }).kind, 'session.resume');
  assert.equal(normalize('omp', 'tool_result', { failed: true }).failed, true);
});

test('tool linkage requires a session and a call ID, scoped by host and child', () => {
  const first = normalize('agy', 'pre', input);
  const last = normalize('agy', 'post', input);
  assert.ok(first.callId);
  assert.equal(first.callId, last.callId);
  assert.notEqual(first.id, last.id);
  assert.equal(first.id, normalize('agy', 'pre', input).id);
  assert.notEqual(first.callId, normalize('claude', 'PreToolUse', input).callId);
  assert.notEqual(first.callId, normalize('agy', 'pre', { ...input, agentId: 'other' }).callId);
  for (const partial of [{ sessionId: 's' }, { toolId: 't' }, {}]) {
    const event = normalize('agy', 'pre', partial);
    assert.equal(event.callId, null);
    assert.notEqual(event.id, normalize('agy', 'pre', partial).id);
  }
});
