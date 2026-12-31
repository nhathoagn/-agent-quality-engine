import { closeSync, constants, fstatSync, lstatSync, openSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { toolGroup } from './events.mjs';
import { record } from './store.mjs';

export function probeFile(token) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(token)) return;
  return join(tmpdir(), 'aqe-' + token + '.jsonl');
}

export function observe(file, host, event, input) {
  if (process.env.AQE_RUN) {
    try {
      record(process.env.AQE_RUN, host, event, input);
    } catch {
      process.stderr.write('AQE: observation unavailable\n');
    }
  }
  if (!file) return;
  const { tool, sessionId, toolId, failed, resumed, agentId } = input;
  const line = JSON.stringify({
    host, event, tool: toolGroup(tool), hasSessionId: Boolean(sessionId),
    hasToolId: Boolean(toolId), failed: typeof failed === 'boolean' ? failed : null,
    hasAgentId: Boolean(agentId), resumed: typeof resumed === 'boolean' ? resumed : undefined,
  });
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size >= 1024 * 1024) return;
    const fd = openSync(file, constants.O_WRONLY | constants.O_APPEND);
    try {
      const target = fstatSync(fd);
      if (target.ino === stat.ino && target.dev === stat.dev && target.nlink === 1) writeSync(fd, line + '\n');
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') process.stderr.write('AQE: probe unavailable\n');
  }
}

export async function readHook() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 1024 * 1024) return;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
}
