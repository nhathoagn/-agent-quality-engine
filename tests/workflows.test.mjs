import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const engine = fileURLToPath(new URL('..', import.meta.url));
const mykit = fileURLToPath(new URL('../../my-hasness/', import.meta.url));
const name = 'agent-quality-engine';
const json = path => JSON.parse(readFileSync(path, 'utf8'));

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'aqe-workflows-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function copyEngine(root) {
  const dir = join(root, name);
  mkdirSync(dir);
  for (const part of ['plugin.json', 'hooks.json', 'adapters', 'skills', 'profiles', 'core', 'cli.mjs']) {
    cpSync(join(engine, part), join(dir, part), { recursive: true });
  }
  return dir;
}

test('demo CLI registers and routes from a standalone checkout without mykit', t => {
  const root = workspace(t);
  const cli = join(copyEngine(root), 'cli.mjs');
  const cwd = join(root, 'project');
  mkdirSync(cwd);
  function invoke(command, id, data) {
    const result = spawnSync(process.execPath, [cli, command, id], {
      cwd, input: JSON.stringify(data), encoding: 'utf8',
      env: { HOME: root, USERPROFILE: root, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  const { token } = invoke('register', 'DEMO-21', {
    dataset: 'demo', host: 'agy', hostVersion: '1.6.5', mode: 'cli', kind: 'fix', difficulty: 'low', profile: 'go',
  });
  const plan = invoke('route', token, { files: ['main.go'], wording: true });
  assert.equal(plan.writer, 'coding');
  assert.deepEqual(plan.roles, ['coding']);
});

test('offline mykit sync preserves aliases and exposes exactly one AGY plugin across toggles and native installs', {
  skip: !existsSync(mykit) && 'optional sibling my-hasness not present',
}, async t => {
  const { syncAgy } = await import('../../my-hasness/manager/adapters/agy.mjs');
  const { syncClaude } = await import('../../my-hasness/manager/adapters/claude.mjs');
  const { resolvePiConfig } = await import('../../my-hasness/manager/adapters/pi.mjs');
  const { listSkillDirs } = await import('../../my-hasness/manager/fs-ops.mjs');
  const root = workspace(t);
  const labDir = join(root, 'my-hasness');
  const agyDir = join(root, 'agy');
  const claudeDir = join(root, 'claude');
  const workflows = join(labDir, 'runtime/workflows');
  cpSync(join(mykit, 'runtime/workflows'), workflows, { recursive: true });
  for (const key of ['MYKIT_KITS_FILE', 'MYKIT_STATE_FILE', 'PI_LAB_PLUGINS']) {
    const previous = process.env[key];
    delete process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  process.env.PI_LAB_PLUGINS = root;
  const manifest = json(join(mykit, 'kits.json'));
  manifest.kits = manifest.kits.filter(kit => [name, 'core-workflows'].includes(kit.name));
  const kit = manifest.kits.find(kit => kit.name === name);
  kit.enabled = false;
  const sync = () => {
    writeFileSync(join(labDir, 'kits.json'), JSON.stringify(manifest));
    const result = syncAgy({ labDir, agyDir });
    assert.deepEqual(result.conflicts, []);
    return result;
  };
  const plugins = join(agyDir, 'plugins');
  const managed = join(plugins, `kit-${name}`);
  const catalog = join(agyDir, 'skills/kit-workflows/SKILL.md');
  sync();
  assert.ok(!existsSync(managed));
  const index = readFileSync(catalog, 'utf8');
  const pi = resolvePiConfig({ labDir, cwd: root });
  assert.ok(pi.args.includes(workflows));
  assert.deepEqual(syncClaude({ labDir, claudeDir }).conflicts, []);
  for (const alias of ['coding', 'fixbug', 'verify-pw']) {
    const file = join(workflows, `${alias}.md`);
    assert.ok(index.includes(`\`/${alias}\`: \`${file.replaceAll('\\', '/')}\``));
    assert.equal(readFileSync(join(claudeDir, 'commands', `kit-${alias}.md`), 'utf8'), readFileSync(file, 'utf8'));
  }
  kit.enabled = true;
  assert.ok(sync().warnings.some(message => message.includes(name)));
  assert.ok(!existsSync(managed));
  const source = copyEngine(root);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(sync().warnings, []);
    assert.deepEqual(readdirSync(plugins), [`kit-${name}`]);
    assert.equal(json(join(managed, 'plugin.json')).name, name);
    assert.deepEqual(json(join(managed, 'hooks.json')), json(join(source, 'hooks.json')));
    assert.deepEqual(listSkillDirs(join(managed, 'skills')).map(skill => skill.name), ['aqe-doctor', 'backend', 'browser', 'qa']);
    assert.deepEqual(readdirSync(join(agyDir, 'skills')), ['kit-workflows']);
  }
  kit.enabled = false;
  sync();
  assert.ok(!existsSync(managed));
  kit.enabled = true;
  sync();
  const native = join(plugins, name);
  cpSync(source, native, { recursive: true });
  assert.ok(sync().warnings.some(message => message.includes(name)));
  assert.deepEqual(readdirSync(plugins), [name]);
  kit.enabled = false;
  sync();
  assert.deepEqual(json(join(native, 'hooks.json')), json(join(source, 'hooks.json')));
  assert.equal(readFileSync(catalog, 'utf8'), index);
});
