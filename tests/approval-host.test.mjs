import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));
const docker = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', stdio: 'pipe', timeout: 20000 }).trim();

test('the unprivileged CLI requires two enrolled signers and rechecks the approved ticket', { timeout: 120000 }, t => {
  const actor = generateKeyPairSync('ed25519');
  const reviewer = generateKeyPairSync('ed25519');
  const entry = (pair, role, personId) => ({ role, personId, key: pair.publicKey.export({ type: 'spki', format: 'pem' }) });
  const registry = JSON.stringify({
    dev: entry(actor, 'actor', 'one'), qa: entry(reviewer, 'reviewer', 'two'), alias: entry(reviewer, 'reviewer', 'one'),
  });
  const container = docker(['create', '--pull=never', '--network', 'none', '--user', 'node', '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges', '-e', 'HOME=/tmp', 'node:24-bookworm', 'sleep', '150']);
  t.after(() => docker(['rm', '-f', container]));
  const copy = (path, name) => docker(['cp', path, `${container}:/${name}`]);
  for (const path of ['cli.mjs', 'core', 'adapters', 'profiles']) copy(join(root, path), path);
  copy(join(root, '../evidence-guard/scripts'), 'guard');
  docker(['start', container]);
  docker(['exec', '-i', '--user', '0', container, 'node', '-e', `
    const fs = require('node:fs');
    fs.mkdirSync('/etc/agent-quality-engine', { mode: 0o755 });
    fs.writeFileSync('/etc/agent-quality-engine/reviewers.json', fs.readFileSync(0), { flag: 'wx', mode: 0o644 });
  `], registry);
  const exec = (...args) => docker(['exec', '-w', '/tmp/repo', container, ...args]);
  docker(['exec', container, 'mkdir', '/tmp/repo']);
  const cli = (args, data) => docker(['exec', '-i', '-w', '/tmp/repo', container, 'node', '/cli.mjs', ...args], JSON.stringify(data));
  const run = (args, data) => JSON.parse(cli(args, data));
  assert.equal(exec('id', '-u'), '1000');
  assert.equal(exec('stat', '-c', '%u', '/etc/agent-quality-engine/reviewers.json'), '0');
  assert.throws(() => exec('test', '-w', '/etc/agent-quality-engine/reviewers.json'));
  assert.deepEqual(run(['qa-check', 'dev', 'qa']), { ready: true, status: 'READY' });
  for (const name of ['dev', 'alias', 'unknown']) assert.throws(() => cli(['qa-check', 'dev', name]));
  exec('git', 'init', '--quiet');
  exec('node', '-e', `require('fs').writeFileSync('check.js', 'console.log(JSON.stringify({rows:[2]}))')`);
  exec('git', 'update-index', '--add', 'check.js');
  const identities = { actor: 'dev', reviewer: 'qa' };
  const item = { id: 'F01', input: {}, expected: { rows: [1] }, command: 'node check.js', check: 'default' };
  const oracle = { version: 1, environment: 'local', requirements: [{ id: 'R1', source: 'test-v1', cases: [item] }] };
  const group = { dataset: 'demo', hostVersion: '1.0.0', mode: 'manual', kind: 'fix', difficulty: 'low', profile: 'other', oracle };
  function attempt(host) {
    const start = run(['register', 'DEMO-13'], { ...group, host });
    const { token } = run(['attempt', start.token, 'after']);
    const { revision } = run(['qa-begin', token]);
    const output = exec('node', '/guard/guard.mjs', 'verify', '--', 'node', 'check.js');
    const actual = JSON.parse(output.split('\n').find(line => line.startsWith('{')));
    run(['qa-capture', token], { build: revision, environment: 'local', results: [{ id: 'F01', kind: 'real', input: {}, actual }] });
    run(['stop', token, 'done']);
    return token;
  }
  const token = attempt('omp');
  const draft = run(['qa-review', token], identities);
  assert.equal(draft.approvalStatus, 'PENDING_SIGNATURES');
  assert.equal(draft.verdict, 'BLOCKED');
  const message = cli(['qa-message', 'dev', 'qa'], draft);
  assert.equal(message, draft.message);
  assert.throws(() => cli(['qa-message', 'dev', 'qa'], { ...draft, observed: 'PASS' }));
  assert.throws(() => cli(['qa-message', 'dev', 'qa'], { ...draft, dossier: { ...draft.dossier, revision: 'changed' } }));
  const signature = pair => sign(null, Buffer.from(message), pair.privateKey).toString('base64');
  const proof = { ...identities, actorSignature: signature(actor), reviewerSignature: signature(reviewer) };
  assert.equal(run(['qa-review', token], { ...proof, reviewerSignature: proof.actorSignature }).verified, false);
  assert.equal(run(['qa-review', token], proof).verified, true);
  assert.throws(() => run(['qa-review', token], proof));
  assert.equal(run(['qa-status', token]).verdict, 'FAIL');
  const report = () => run(['qa-report', token, 'json', 'DEMO-13']);
  assert.equal(report().approvalStatus, 'VERIFIED');
  assert.equal(report().verdict, 'FAIL');
  assert.ok(!JSON.stringify(report()).includes(proof.actorSignature));
  const other = attempt('claude');
  assert.equal(run(['qa-review', other], proof).verified, false);
  assert.equal(report().verified, false);
  assert.equal(report().approvalStatus, 'STALE_EVIDENCE');
});
