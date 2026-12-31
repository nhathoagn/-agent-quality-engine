import { observe, probeFile } from '../core/probe.mjs';

export default function activate(api) {
  const file = probeFile(process.env.AQE_PROBE);
  if (!file && !process.env.AQE_RUN) return;
  for (const event of ['session_start', 'agent_start', 'tool_call', 'tool_result', 'agent_end', 'session_shutdown']) {
    api.on(event, (payload, ctx) => {
      observe(file, 'omp', event, {
        tool: payload.toolName, toolId: payload.toolCallId,
        cwd: ctx?.cwd ?? process.cwd(), agentId: payload.agentId,
        handoffId: process.env.AQE_HANDOFF,
        sessionId: ctx?.sessionManager?.getSessionId?.(),
        failed: event === 'tool_result' ? payload.isError : null,
      });
    });
  }
}
