import { observe, probeFile, readHook } from '../../core/probe.mjs';

const file = probeFile(process.env.AQE_PROBE);
if (file || process.env.AQE_RUN) {
  const input = await readHook();
  const event = input?.hook_event_name;
  if (['SessionStart', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'SubagentStart', 'SubagentStop', 'Stop', 'SessionEnd'].includes(event)) {
    observe(file, 'claude', event, {
      tool: input.tool_name, sessionId: input.session_id, toolId: input.tool_use_id,
      failed: event === 'PostToolUseFailure' ? true : null,
      resumed: event === 'SessionStart' && typeof input.source === 'string' ? input.source === 'resume' : undefined,
      agentId: input.agent_id,
      handoffId: process.env.AQE_HANDOFF,
      cwd: input.cwd ?? process.cwd(),
    });
  }
}
