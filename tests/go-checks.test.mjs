import test from 'node:test';
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checks } from '../profiles/golang/checks.mjs';

const file = realpathSync(new URL('./filter/main_test.go', import.meta.url));

test('plans uncached package checks from the fixture directory, not the CLI cwd', () => {
  const plan = checks(file);
  assert.equal(plan.package, 'example.invalid/aqe/filter');
  const cwd = dirname(file);
  const expected = [
    { name: 'test', command: 'go', args: ['test', '-json', '-count=1', '.'], cwd },
    { name: 'vet', command: 'go', args: ['vet', '.'], cwd },
  ];
  if (process.env.CGO_ENABLED === '0' && process.platform !== 'darwin') {
    assert.equal(plan.race, 'unavailable');
  } else {
    assert.equal(plan.race, 'conditional');
    expected.push({ name: 'race', command: 'go', args: ['test', '-race', '-count=1', '.'], cwd });
  }
  assert.deepEqual(plan.commands, expected);
});

test('non-Go source does not schedule checks or imply race coverage', () => {
  const plan = checks(fileURLToPath(import.meta.url));
  assert.deepEqual(plan.commands, []);
  assert.equal(plan.race, 'unavailable');
});
