import { observe, probeFile, readHook } from '../../core/probe.mjs';

const file = probeFile(process.env.AQE_PROBE);
const event = process.argv[2];
if ((file || process.env.AQE_RUN) && ['pre', 'post'].includes(event)) {
  const input = await readHook();
  if (input?.toolCall && typeof input.toolCall === 'object') observe(file, 'agy', event, {
    tool: input.toolCall.name ?? (typeof input.toolCall.args?.CommandLine === 'string' ? 'run_command' : undefined),
    toolId: input.toolCall.id,
    cwd: input.cwd ?? input.workspacePaths?.[0] ?? input.toolCall.args?.Cwd,
    agentId: input.agentId,
    handoffId: process.env.AQE_HANDOFF,
    sessionId: input.sessionId, failed: event === 'post' ? input.toolResult?.isError : null,
  });
}
