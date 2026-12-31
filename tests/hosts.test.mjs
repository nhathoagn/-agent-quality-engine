import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { environment, pack } from './package-fixture.mjs';

function invoke(binary, args, cwd, env, input = '') {
  const result = spawnSync(binary, args, { cwd, env, input, encoding: 'utf8', timeout: 25000, maxBuffer: 4194304 });
  assert.equal(result.status, 0, `${binary}: ${result.error?.code ?? result.signal ?? result.status}`);
  return result.stdout;
}

function session(host, plugin, cwd, env) {
  if (host === 'omp') {
    const output = invoke(host, ['--model=openai/gpt-4o', '--mode', 'rpc', '--no-ui', '--no-session', '--no-extensions',
      '--no-lsp', '--no-skills', '--no-rules', '--only-mcp=aqe-none', '--offline', '-e',
      join(plugin, 'extensions/agent-quality-engine.mjs'), '--skill', join(plugin, 'skills')], cwd, env);
    assert.ok(output.includes('"type":"ready"'), 'OMP did not initialize RPC');
  } else {
    const control = { type: 'control_request', request_id: 'checkpoint', request: { subtype: 'initialize' } };
    const output = invoke(host, ['--plugin-dir', plugin, '--print', '--verbose', '--input-format', 'stream-json',
      '--output-format', 'stream-json', '--no-session-persistence', '--strict-mcp-config'], cwd, env, JSON.stringify(control) + '\n');
    assert.ok(output.includes('agent-quality-engine:aqe-doctor'), 'Claude did not discover the plugin skill');
  }
}

test('packed host checkpoint without prompts, credentials or user settings', async t => {
  const root = mkdtempSync(join(tmpdir(), 'aqe-native-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const archive = pack(root);
  for (const host of ['agy', 'claude', 'omp']) await t.test(host, () => {
    const home = join(root, host);
    const cwd = join(home, 'work');
    mkdirSync(cwd, { recursive: true });
    const env = { ...environment(home), CLAUDE_CONFIG_DIR: join(home, 'claude'), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      DISABLE_AUTOUPDATER: '1', PI_CODING_AGENT_DIR: join(home, 'agent'), OMP_AGENT_DIR: join(home, 'agent') };
    const version = invoke(host, ['--version'], cwd, env).match(/\b\d+\.\d+\.\d+\b/)?.[0];
    assert.ok(version, 'Missing host version');
    t.diagnostic(`${host} ${version}, AQE ${archive.version}`);
    invoke('tar', ['-xzf', join(root, archive.filename)], home, env);
    const plugin = join(home, 'package');
    if (host === 'agy') {
      const validation = JSON.parse(invoke(host, ['plugin', 'validate', '.', '--json'], plugin, env));
      assert.equal(validation.components.skills, 4);
      assert.equal(validation.components.hooks, 1);
      const plugins = join(home, '.gemini/config/plugins');
      mkdirSync(plugins, { recursive: true });
      const listed = () => JSON.stringify(JSON.parse(invoke(host, ['plugin', 'list', '--json'], cwd, env))).includes(archive.name);
      assert.equal(listed(), false);
      const installed = join(plugins, archive.name);
      renameSync(plugin, installed);
      assert.equal(listed(), true);
      renameSync(installed, plugin);
      assert.equal(listed(), false);
      return;
    }
    if (host === 'claude') assert.equal(JSON.parse(invoke(host, ['plugin', 'validate', '.', '--json'], plugin, env)).success, true);
    const cli = (...args) => JSON.parse(invoke(process.execPath, [join(plugin, 'cli.mjs'), ...args], cwd, env));
    const run = cli('start', 'DEMO-HOST');
    const events = () => cli('history', run.token).attempts[0].events;
    const probe = cli('probe');
    session(host, plugin, cwd, { ...env, AQE_PROBE: probe.token, AQE_RUN: run.token });
    const rows = events();
    assert.deepEqual(rows.map(row => row.kind), ['session.start', 'session.end']);
    assert.ok(rows.every(row => row.host === host && row.sessionId && row.sessionId === rows[0].sessionId));
    const evidence = readFileSync(probe.file, 'utf8');
    const observed = evidence.trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(observed.map(row => row.event), host === 'omp' ? ['session_start', 'session_shutdown'] : ['SessionStart', 'SessionEnd']);
    assert.ok(observed.every(row => row.host === host && row.hasSessionId));
    session(host, plugin, cwd, env);
    assert.equal(readFileSync(probe.file, 'utf8'), evidence);
    assert.deepEqual(events(), rows);
    cli('stop', run.token, 'done');
  });
});
