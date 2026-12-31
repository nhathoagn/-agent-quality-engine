import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const engine = resolve(fileURLToPath(new URL('..', import.meta.url)));

export function environment(home) {
  return {
    HOME: home, USERPROFILE: home, TMPDIR: home, TMP: home, TEMP: home,
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec,
    APPDATA: home, LOCALAPPDATA: home, GIT_CEILING_DIRECTORIES: home,
  };
}

export function pack(root) {
  const options = {
    cwd: root, encoding: 'utf8', stdio: 'pipe',
    env: { ...environment(root), AQE_SOURCE: engine, npm_config_cache: join(root, 'cache') },
  };
  const flags = ['--offline', '--ignore-scripts', '--no-update-notifier', '--json'];
  const output = process.platform === 'win32'
    ? execFileSync('cmd.exe', ['/d', '/c', 'npm.cmd', 'pack', '"%AQE_SOURCE%"', ...flags], { ...options, windowsVerbatimArguments: true })
    : execFileSync('npm', ['pack', engine, ...flags], options);
  const [archive] = JSON.parse(output);
  assert.equal(archive.name, 'agent-quality-engine');
  assert.equal(archive.version, JSON.parse(readFileSync(join(engine, 'package.json'), 'utf8')).version);
  assert.ok(!archive.files.some(({ path }) => path.startsWith('tests/')));
  return archive;
}
