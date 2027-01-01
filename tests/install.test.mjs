import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { environment, pack } from './package-fixture.mjs';
const mykit = new URL('../../my-hasness/', import.meta.url);
const name = 'agent-quality-engine';
const json = file => JSON.parse(readFileSync(file, 'utf8'));

function guardSettings(home) {
  const files = new Map();
  for (const dir of ['.gemini/config', '.claude', '.omp/agent']) {
    for (const [path, value] of [
      ['settings.json', { permissions: { deny: ['Bash'] } }],
      ['plugins/user-guard/plugin.json', { name: 'user-guard', version: '1.0.0' }],
    ]) {
      const file = join(home, dir, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
      files.set(file, { text: JSON.stringify(value), mode: statSync(file).mode });
    }
  }
  return () => {
    for (const [file, { text, mode }] of files) {
      assert.equal(readFileSync(file, 'utf8'), text, file);
      assert.equal(statSync(file).mode, mode, file);
    }
  };
}

function sync(home, enabled) {
  const lab = join(home, 'my-hasness');
  mkdirSync(lab, { recursive: true });
  const manifest = json(new URL('kits.json', mykit));
  manifest.kits = manifest.kits.filter(kit => kit.name === name);
  manifest.kits[0].enabled = enabled;
  writeFileSync(join(lab, 'kits.json'), JSON.stringify(manifest));
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { syncAgy } from ${JSON.stringify(new URL('manager/adapters/agy.mjs', mykit).href)};
    import { syncClaude } from ${JSON.stringify(new URL('manager/adapters/claude.mjs', mykit).href)};
    const labDir = process.cwd();
    console.log(JSON.stringify([syncAgy({ labDir }), syncClaude({ labDir })]));
  `], { cwd: lab, env: environment(home), encoding: 'utf8' });
  for (const result of JSON.parse(output)) {
    assert.deepEqual(result.conflicts, []);
    assert.deepEqual(result.warnings, []);
  }
  assert.equal(existsSync(join(home, '.gemini/config/plugins', `kit-${name}`)), enabled);
  assert.equal(existsSync(join(home, '.claude/skills/kit-backend/SKILL.md')), enabled);
}

function lifecycle(home, archive, managed) {
  const cwd = join(home, 'project');
  mkdirSync(cwd, { recursive: true });
  const unchanged = guardSettings(home);
  const plugins = join(home, '.gemini/config/plugins');
  const source = join(managed ? home : plugins, name);
  const agy = managed ? join(plugins, `kit-${name}`) : source;
  const saved = join(home, 'saved-observation');
  const env = environment(home);
  const invoke = (args, input, extra) => execFileSync(process.execPath, args, {
    cwd, env: { ...env, ...extra }, input: JSON.stringify(input), encoding: 'utf8', stdio: 'pipe',
  });
  const cli = (args, input) => JSON.parse(invoke([join(source, 'cli.mjs'), ...args], input));
  function install() {
    execFileSync('tar', ['-xzf', `../${archive.filename}`], { cwd: home, env });
    renameSync(join(home, 'package'), source);
    if (managed) sync(home, true);
    for (const file of [join(source, 'package.json'), join(agy, 'plugin.json'), join(source, '.claude-plugin/plugin.json')]) {
      const manifest = json(file);
      assert.equal(manifest.name, name);
      assert.equal(manifest.version, archive.version);
    }
    unchanged();
  }
  function emit(extra) {
    const group = json(join(agy, 'hooks.json'))['aqe-diagnostics'];
    assert.equal(group.enabled, true);
    const pre = group.PreToolUse.find(rule => new RegExp(rule.matcher).test('edit_file'));
    const [, script, phase] = /^node (\S+) (\w+)$/.exec(pre.hooks[0].command);
    assert.equal(invoke([join(agy, script), phase], { cwd, toolCall: { name: 'edit_file', id: 'demo' } }, extra), '');
    const command = json(join(source, 'hooks/hooks.json')).hooks.PreToolUse[0].hooks[0].command;
    const [, hook] = /^node "\$\{CLAUDE_PLUGIN_ROOT\}\/(.+)"$/.exec(command);
    assert.equal(invoke([join(source, hook)], { cwd, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_use_id: 'demo' }, extra), '');
    const omp = json(join(source, 'package.json')).omp;
    assert.ok(existsSync(join(source, omp.skills[0], 'backend/SKILL.md')));
    const extension = pathToFileURL(join(source, omp.extensions[0]));
    assert.equal(invoke(['--input-type=module', '-e', `
      import activate from ${JSON.stringify(extension.href)};
      activate({ on(event, callback) {
        if (event === 'tool_call' && callback({ toolName: 'edit', toolCallId: 'demo' }, { cwd: process.cwd() }) !== undefined)
          throw Error('Observer changed the tool decision');
      } });
    `], undefined, extra), '');
  }

  install();
  const draft = cli(['qa-draft'], { ticket: 'DEMO', description: 'Input: {"status":0}\nActual: HTTP 200' });
  assert.equal(draft.status, 'NEEDS_INPUT');
  assert.ok(draft.gaps.includes('F01:MISSING_EXPECTED'));
  const url = 'http://127.0.0.1:4567/';
  const control = url + 'api';
  const [locked] = cli(['browser-plan'], {
    mode: 'collection', urls: [url, control, url + 'health'], buildUrl: url + 'health', buildField: 'commit',
    scope: { role: 'guest', dataset: 'demo', locale: 'en-US', timezoneId: 'UTC', viewport: { width: 800, height: 600 } },
    screens: { summary: { role: 'detail', selector: 'strong', path: ['name'], dom: true } },
    cases: [{ id: 'Name', screen: 'summary', url, control, requests: [control], expected: { status: 200, rows: ['A'] } }],
  });
  assert.equal(locked.expected.domMatches, true);
  emit();
  assert.ok(!existsSync(join(home, '.aqe')));
  const run = cli(['start', 'DEMO']);
  assert.equal(run.version, 1);
  const history = () => cli(['history', run.token]);
  emit({ AQE_RUN: run.token });
  const before = history();
  assert.equal(before.registration, undefined);
  assert.deepEqual(before.attempts[0].events.map(e => [e.host, e.kind]), [
    ['agy', 'tool.start'], ['claude', 'tool.start'], ['omp', 'tool.start'],
  ]);

  if (managed) sync(home, false);
  renameSync(source, saved);
  install();
  assert.deepEqual(history(), before);
  const probe = cli(['probe']);
  emit({ AQE_PROBE: probe.token });
  assert.deepEqual(history(), before);
  const lines = readFileSync(probe.file, 'utf8');
  assert.deepEqual(lines.trim().split('\n').map(line => JSON.parse(line).host), ['agy', 'claude', 'omp']);
  const after = cli(['attempt', run.token, 'after']);
  emit({ AQE_RUN: after.token });
  assert.equal(readFileSync(probe.file, 'utf8'), lines);
  const upgraded = history();
  assert.deepEqual(upgraded.attempts[0], before.attempts[0]);
  assert.deepEqual(upgraded.attempts[1].events.map(e => e.host), ['agy', 'claude', 'omp']);
  writeFileSync(join(cwd, 'main.go'), 'package main');
  const settings = join(cwd, '.aqe.json');
  writeFileSync(settings, JSON.stringify({ enabled: false }));
  const demo = cli(['register', 'DEMO-OPT-OUT'], {
    dataset: 'demo', host: 'agy', hostVersion: '1.6.5', mode: 'manual', kind: 'fix', difficulty: 'low', profile: 'go',
  });
  const init = () => cli(['coordinate', demo.token], { action: 'init', files: ['main.go'] });
  assert.throws(init, error => /BLOCKED/.test(error.stderr));
  writeFileSync(settings, JSON.stringify({ enabled: true, maxReworks: 1 }));
  const state = init();
  assert.equal(state.plan.dispatch, 'manual');
  writeFileSync(settings, JSON.stringify({ enabled: false }));
  assert.equal(cli(['coordinate', demo.token], { action: 'cancel', revision: state.revision }).status, 'cancel');
  rmSync(settings);
  unchanged();

  if (managed) sync(home, false);
  renameSync(source, join(home, 'retired'));
  renameSync(saved, source);
  if (managed) sync(home, true);
  emit();
  assert.deepEqual(history(), upgraded);
  assert.equal(readFileSync(probe.file, 'utf8'), lines);
  cli(['stop', after.token, 'done']);
  if (managed) sync(home, false);
  assert.deepEqual(history(), { ...upgraded, status: 'done' });
  unchanged();
}

test('offline package: P1 data upgrade and saved-tree rollback, not a historical binary or host session', async t => {
  const root = mkdtempSync(join(tmpdir(), 'aqe install-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const archive = pack(root);
  for (const guide of ['qa-ticket', 'aqe-collection']) {
    assert.ok(archive.files.some(file => file.path === `docs/features/${guide}.md`));
  }
  await t.test('standalone AGY, Claude and OMP adapters', () => lifecycle(join(root, 'native'), archive, false));
  await t.test('mykit AGY plugin and Claude skills alongside native Claude and OMP adapters', {
    skip: !existsSync(mykit) && 'optional sibling my-hasness not present',
  }, () => lifecycle(join(root, 'managed'), archive, true));
});
