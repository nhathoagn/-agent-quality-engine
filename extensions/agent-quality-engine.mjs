import { observe, probeFile } from '../core/probe.mjs';

export default function activate(api) {
  const file = probeFile(process.env.AQE_PROBE);
  if (!file && !process.env.AQE_RUN) return;
  const sessions = new Map();
  for (const event of ['session_start', 'agent_start', 'tool_call', 'tool_result', 'turn_end', 'agent_end', 'session_shutdown']) {
    api.on(event, (payload, ctx) => {
      const manager = ctx?.sessionManager;
      const sessionId = manager?.getSessionId?.();
      const agent = ctx?.agent;
      const send = (kind, fields) => observe(file, 'omp', kind, {
        cwd: ctx?.cwd ?? process.cwd(), handoffId: process.env.AQE_HANDOFF,
        sessionId, sessionFile: manager?.getSessionFile?.(), agentId: agent?.id ?? payload.agentId,
        parentId: agent?.parentId, parentSession: agent?.kind === 'sub' ? manager?.getHeader?.()?.parentSession : undefined,
        ...fields,
      });
      if (event === 'session_start') {
        const resumed = payload.reason === 'resume' || manager?.getEntries?.().some(entry => entry.type === 'message');
        return send(event, { resumed });
      }
      const pending = sessions.get(sessionId);
      if (event === 'turn_end') {
        if (!pending) return;
        for (const result of payload.toolResults ?? []) {
          const toolId = result.toolCallId;
          if (!pending.has(toolId)) continue;
          const blocked = result.isError === true && Array.isArray(result.content) && result.content.some(block =>
            block.type === 'text' && /^evidence-guard: (?:commit blocked|push-or-pr blocked|direct access to evidence-guard\.json is blocked)/.test(block.text));
          send(blocked ? 'tool_blocked' : 'tool_result', { toolId, tool: pending.get(toolId), failed: result.isError });
          pending.delete(toolId);
        }
        return;
      }
      if (event === 'agent_end' || event === 'session_shutdown') {
        if (pending) {
          for (const [toolId, tool] of pending) send('tool_missing', { toolId, tool });
          sessions.delete(sessionId);
        }
        if (event === 'session_shutdown') return send(event);
        const reason = payload.messages?.findLast(message => message.role === 'assistant')?.stopReason;
        if (reason === 'aborted') return send('agent_cancel');
        if (reason === 'error') return send('agent_error', { failed: true });
        return send(event);
      }
      const toolId = payload.toolCallId;
      if (event === 'tool_call' && typeof sessionId === 'string' && sessionId.trim() &&
          typeof toolId === 'string' && toolId.trim()) {
        if (!pending) sessions.set(sessionId, new Map());
        sessions.get(sessionId).set(toolId, payload.toolName);
      }
      if (event === 'tool_result') pending?.delete(toolId);
      send(event, { tool: payload.toolName, toolId, failed: event === 'tool_result' ? payload.isError : null });
    });
  }
}
