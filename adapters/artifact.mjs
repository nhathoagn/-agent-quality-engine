import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { isAbsolute } from 'node:path';

function run(command, ...args) {
  return execFileSync(command, args, {
    encoding: 'utf8', timeout: 8000, maxBuffer: 128 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

function release(target) {
  if (!isAbsolute(target)) throw Error('Expected absolute release path');
  const fd = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(fd);
    if (!before.isFile() || !before.size) throw Error('Expected release file');
    const hash = createHash('sha256');
    const chunk = Buffer.allocUnsafe(128 * 1024);
    let remaining = before.size;
    while (remaining) {
      const size = readSync(fd, chunk, 0, Math.min(chunk.length, remaining));
      if (!size) throw Error('Truncated release');
      hash.update(chunk.subarray(0, size));
      remaining -= size;
    }
    if (fstatSync(fd).ctimeMs !== before.ctimeMs) throw Error('Changed release');
    return hash.digest('hex');
  } finally {
    closeSync(fd);
  }
}

function docker(target, sha256) {
  if (!/^[a-zA-Z0-9][\w.-]{0,127}$/.test(target)) throw Error('Invalid container');
  const endpoint = process.env.DOCKER_HOST || run('docker', 'context', 'inspect', '--format', '{{.Endpoints.docker.Host}}');
  if (!/^(unix|npipe):\/\//.test(endpoint)) throw Error('Local Docker only');
  const inspect = (kind, format, id) => run('docker', '--host', endpoint, kind, 'inspect', '--format', format, id);
  const [running, container, image, started] = inspect('container', '{{.State.Running}} {{.Id}} {{.Image}} {{.State.StartedAt}}', target).split(' ');
  if (running !== 'true' || !started || !/^sha256:[a-f0-9]{64}$/.test(image)) throw Error('Container unavailable');
  const digests = JSON.parse(inspect('image', '{{json .RepoDigests}}', image));
  if (!digests?.some(value => value.endsWith('@sha256:' + sha256))) return null;
  return createHash('sha256').update(`${container}:${image}:${started}`).digest('hex');
}

export function inspectArtifact(pin) {
  if (!pin) return undefined;
  const target = process.env.AQE_ARTIFACT_TARGET;
  try {
    if (!target) throw Error('Missing artifact');
    const identity = pin.kind === 'docker' ? docker(target, pin.sha256) : release(target);
    if (!identity || (pin.kind === 'release' && identity !== pin.sha256)) return { status: 'DIGEST_MISMATCH' };
    const clean = run('git', 'rev-parse', 'HEAD') === pin.commit && !run('git', 'status', '--porcelain');
    return { status: clean ? 'MATCH' : 'SOURCE_MISMATCH', identity };
  } catch {
    return { status: 'UNAVAILABLE' };
  }
}
