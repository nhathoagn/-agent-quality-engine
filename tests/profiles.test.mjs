import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkProfile } from '../profiles/check.mjs';

function tree(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'aqe-profiles-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = join(home, 'project');
  mkdirSync(root);
  const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
  const invoke = (cmd, arg, input) => JSON.parse(execFileSync(process.execPath, [cli, cmd, arg], {
    cwd: root, env: { ...process.env, HOME: home, USERPROFILE: home, GOWORK: 'off' },
    input: JSON.stringify(input), stdio: 'pipe',
  }));
  function put(path, text = '') {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    return path;
  }
  function plan(profile, files) {
    const { token } = invoke('register', 'DEMO', { dataset: 'demo', host: 'agy', hostVersion: '1.6.5', mode: 'manual',
      kind: 'fix', difficulty: 'medium', profile });
    return invoke('route', token, { files, roles: ['backend', 'browser'] });
  }
  return { root, put, invoke, plan };
}

test('Spring, NestJS and .NET select no unrelated playbooks despite an enclosing React project', t => {
  const { root, put, plan } = tree(t);
  put('package.json', JSON.stringify({ dependencies: { react: '^18' } }));
  put('web/api/package.json', JSON.stringify({ dependencies: { '@nestjs/core': '11', react: '18' } }));
  put('spring/pom.xml', '<artifactId>spring-boot</artifactId>');
  put('dotnet/Server.csproj', '<Project Sdk="Microsoft.NET.Sdk.Web"/>');
  const files = [put('web/api/main.ts'), put('spring/Service.java'), put('dotnet/Server.cs')];
  for (const file of files) assert.equal(checkProfile(file, root).status, 'unsupported');
  const result = plan('fullstack', files);
  assert.deepEqual(result.context, []);
  assert.deepEqual(result.roles, ['coding']);
  assert.equal(result.profile, 'other');
});

test('Laravel and React select only the applicable backend; a controller is not an executable test', t => {
  const { put, invoke, plan } = tree(t);
  put('api/composer.json', JSON.stringify({ require: { 'laravel/framework': '^12.0' } }));
  put('api/artisan');
  put('api/bootstrap/app.php');
  const source = put('api/app/Http/Controllers/Items.php', '<?php class Items {}');
  put('ui/package.json', JSON.stringify({ dependencies: { react: '18' } }));
  const react = put('ui/App.tsx');
  const detail = invoke('profile', source);
  assert.equal(detail.profile, 'laravel');
  assert.equal(detail.status, 'ready');
  assert.deepEqual(invoke('laravel-profile', source).commands, []);
  const single = plan('laravel', [source, react]);
  assert.equal(single.profile, 'laravel');
  assert.deepEqual(single.roles, ['coding', 'backend']);
  assert.ok(single.context.includes('profiles/laravel/engineering.md'));
  assert.doesNotMatch(JSON.stringify(single), /golang|Go package|React|browser/);
  const mixed = plan('fullstack', [source, react]);
  assert.equal(mixed.profile, 'fullstack');
  assert.deepEqual(mixed.roles, ['coding', 'backend', 'browser']);
  assert.doesNotMatch(JSON.stringify(mixed), /golang|Go package/);
  put('api/app/composer.json', '{}');
  assert.equal(plan('laravel', [source]).profile, 'other');
});

test('root boundaries and unavailable metadata fail closed, valid Go selects its own playbook', t => {
  const { root, put, invoke, plan } = tree(t);
  put('../go.mod', 'module outside');
  const file = put('main.go', 'package main');
  assert.equal(checkProfile(file, root).status, 'blocked');
  assert.equal(checkProfile('../go.mod', root).status, 'blocked');
  assert.equal(plan('go', [file]).profile, 'other');
  put('go.mod', 'module example.invalid/demo');
  assert.equal(invoke('profile', file).profile, 'go');
  assert.ok(plan('go', [file]).context.includes('profiles/golang/engineering.md'));
  put('web/package.json', '{');
  assert.equal(checkProfile(put('web/App.jsx'), root).status, 'blocked');
});
