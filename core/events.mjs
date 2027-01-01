import { createHash, randomBytes } from 'node:crypto';

const kinds = new Map([
  ['agy', new Map([['pre', 'tool.start'], ['post', 'tool.end']])],
  ['claude', new Map([
    ['SessionStart', 'session.start'], ['SessionEnd', 'session.end'],
    ['SubagentStart', 'child.start'], ['SubagentStop', 'child.end'], ['Stop', 'turn.end'],
    ['PreToolUse', 'tool.start'], ['PostToolUse', 'tool.end'], ['PostToolUseFailure', 'tool.end'],
  ])],
  ['omp', new Map([
    ['session_start', 'session.start'], ['session_shutdown', 'session.end'],
    ['agent_start', 'turn.start'], ['agent_end', 'turn.end'],
    ['agent_cancel', 'turn.cancel'], ['agent_error', 'turn.error'],
    ['tool_call', 'tool.start'], ['tool_result', 'tool.end'],
    ['tool_blocked', 'tool.blocked'], ['tool_missing', 'tool.missing'],
  ])],
]);

export function id(...parts) {
  if (!parts.length) return randomBytes(16).toString('hex');
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32);
}

export function toolGroup(name) {
  if (['bash', 'Bash', 'run_command'].includes(name)) return 'shell';
  if (['edit', 'write', 'Edit', 'Write', 'edit_file', 'write_file', 'replace_file_content', 'multi_replace_file_content'].includes(name)) return 'edit';
  return name ? 'other' : 'none';
}

function present(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function normalize(host, event, input) {
  let kind = kinds.get(host)?.get(event);
  if (!kind) return;
  if (kind === 'session.start' && input.resumed === true) kind = 'session.resume';
  const sessionId = present(input.sessionId) ? id(host, input.sessionId) : null;
  const scope = host === 'omp' && present(input.sessionFile) ? id(host, input.sessionFile) : sessionId;
  const agentId = sessionId && present(input.agentId) ? id(scope, input.agentId) : null;
  const parentAgentId = host === 'omp' && agentId && present(input.parentSession) && present(input.parentId)
    ? id(id(host, input.parentSession), input.parentId) : null;
  const isTool = kind.startsWith('tool.');
  const callId = isTool && sessionId && present(input.toolId) ? id(sessionId, agentId, input.toolId) : null;
  const key = kind.startsWith('child.') ? agentId : callId;
  return {
    version: 1, id: key ? id(key, kind) : id(), at: Date.now(), host, kind,
    sessionId, agentId, callId, tool: isTool ? toolGroup(input.tool) : 'none',
    ...(parentAgentId && { parentAgentId }),
    failed: kind === 'tool.blocked' || kind === 'turn.error' ? true
      : kind === 'tool.end' && typeof input.failed === 'boolean' ? input.failed : null,
  };
}
