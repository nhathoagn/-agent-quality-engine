import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('./filter/', import.meta.url));
const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const options = { cwd, encoding: 'utf8', timeout: 90000, env: { ...process.env,
  GOWORK: 'off', GOPROXY: 'off', GOTOOLCHAIN: 'local', GOFLAGS: '', GOENV: 'off' } };

test('Go fixture: map actual httptest subtests and worker cancellation without exposing JSON output', () => {
  const profile = JSON.parse(execFileSync(process.execPath, [cli, 'go-profile', 'main.go'], options));
  assert.equal(profile.package, 'example.invalid/aqe/filter');
  const lines = execFileSync('go', ['test', '-json', '-count=1', '.'], options);
  const mappings = ['F01', 'F02', 'F03', 'Cancellation'].map(id => ({ id, package: profile.package,
    test: id === 'Cancellation' ? 'TestCancellation' : 'TestFilter/' + id }));
  const output = JSON.parse(execFileSync(process.execPath, [cli, 'go-results'], {
    ...options, input: JSON.stringify({ lines, mappings }),
  }));
  assert.deepEqual(output.cases.map(row => [row.id, row.outcome]), mappings.map(row => [row.id, 'PASS']));
  execFileSync('go', ['vet', '.'], options);
});
