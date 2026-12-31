import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { checks } from '../profiles/laravel/checks.mjs';
import { detect } from '../profiles/laravel/detect.mjs';

const manifest = {
  require: { 'laravel/framework': '^12.0' },
  'require-dev': { 'phpunit/phpunit': '^11.0', 'pestphp/pest': '^3.0' },
};
const pure = `<?php
$input = ['limit' => 0];
if (($input['limit'] ?? 10) !== 0 || ($input['missing'] ?? 10) !== 10) exit(1);
echo 'ok';
`;
const unit = 'tests/Unit/LimitTest.php';

function app(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'aqe-laravel-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function put(name, text) {
    const file = join(root, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    return file;
  }
  put('composer.json', JSON.stringify(manifest));
  put('artisan', '<?php');
  put('bootstrap/app.php', '<?php');
  return { root, put };
}

test('only the nearest Composer application owns its PHP sources', t => {
  const { root, put } = app(t);
  const source = put('app/Http/Controllers/Items.php', '<?php');
  assert.deepEqual(detect(source, root), {
    status: 'ready', projectDir: root, source, framework: '^12.0', runners: ['phpunit', 'pest'],
  });
  assert.equal(detect(source, dirname(source)).status, 'unsupported');
  assert.equal(detect(source, join(root, 'bootstrap')).status, 'blocked');
  assert.equal(detect(put('vendor/lib/Other.php', '<?php'), root).status, 'unsupported');
  const nested = put('app/lib/app/Other.php', '<?php');
  for (const data of [{ 'require-dev': manifest.require }, { require: { 'illuminate/support': '*' } },
    { require: { 'laravel/framework': false } }, manifest]) {
    put('app/lib/composer.json', JSON.stringify(data));
    assert.notEqual(detect(nested, root).status, 'ready');
  }
  put('app/lib/composer.json', '{');
  assert.equal(detect(nested, root).status, 'blocked');
  put('app/lib/composer.json', JSON.stringify(manifest));
  put('app/lib/artisan', '<?php');
  put('app/lib/bootstrap/app.php', '<?php');
  assert.equal(detect(nested, root).projectDir, join(root, 'app/lib'));
});

function denied(file, root) {
  const plan = checks(file, root);
  assert.equal(plan.status, 'blocked');
  assert.ok(plan.reason);
  assert.deepEqual(plan.commands, []);
}

test('no command for project code, database operations, aliases or unknown calls', t => {
  const { root, put } = app(t);
  denied(put('app/Limit.php', pure), root);
  denied(put('tests/Feature/LimitTest.php', pure), root);
  assert.deepEqual(checks('index.js', root).commands, []);
  for (const text of [
    'class ExampleTest extends TestCase { use RefreshDatabase; }',
    'uses(DatabaseMigrations::class);',
    "beforeEach(fn () => $this->seed());",
    "Artisan::call('migrate:fresh');",
    "DB::table('items')->insert([]);",
    'Item::factory()->create();',
    'use App\\TestTools as T; T::prepare();',
    "require 'helpers.php';",
    "it('checks a value', fn () => expect(helper())->toBe(0));",
    "$call = 'pre' . 'pare'; $call();",
  ]) denied(put(unit, pure + text), root);
});

for (const [file, text] of [
  ['phpunit.xml', '<phpunit bootstrap="setup.php"/>'],
  ['phpunit.xml.dist', '<phpunit bootstrap="vendor/autoload.php"/>'],
  ['tests/Pest.php', '<?php uses(RefreshDatabase::class);'],
  ['tests/TestCase.php', '<?php trait Setup { use DatabaseTransactions; }'],
  ['tests/bootstrap.php', '<?php seed();'],
  ['tests/Helpers.php', '<?php Item::query()->delete();'],
  ['composer.json', JSON.stringify({ ...manifest, 'autoload-dev': { files: ['setup.php'] } })],
]) test(`untrusted setup in ${file} denies even an inert unit fixture`, t => {
  const { root, put } = app(t);
  put(file, text);
  denied(put(unit, pure), root);
});

test('pure checks support multiple input cases but refuse interpolations and calls inside assertions', t => {
  const { root, put } = app(t);
  const source = pure.replace("echo 'ok';", "$input = ['active' => false, 'role' => null];\nif (($input['active'] ?? true) !== false || ($input['role'] ?? 'guest') !== 'guest') exit(1);\necho 'ok';");
  assert.equal(checks(put(unit, source.replaceAll('\n', '\r\n')), root).commands[0].input, source);
  for (const value of ['seed()', 'DB::transaction($fn)', '"$x"', "0]; seed(); $input = [0"]) {
    denied(put(unit, source.replace('=> 0', '=> ' + value)), root);
  }
});

test('plan pins the independent pure input rather than reopening a mutable test', t => {
  const { root, put } = app(t);
  put(unit, pure);
  const plan = checks(unit, root);
  assert.equal(plan.status, 'ready');
  assert.deepEqual(plan.commands, [
    { name: 'pure-input', command: 'php', args: ['-n'], input: pure, cwd: root },
  ]);
  put(unit, '<?php exit(1);');
  denied(unit, root);
  const php = process.env.AQE_TEST_PHP || 'php';
  const [{ args, input }] = plan.commands;
  assert.equal(execFileSync(php, args, { input, encoding: 'utf8', timeout: 3000 }), 'ok');
});
