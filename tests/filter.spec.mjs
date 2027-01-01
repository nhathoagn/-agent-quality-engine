import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { compareCollection, correlate } from '../skills/browser/correlate.mjs';
import { collectionPlan, observeCollections, scenarioKeys } from '../skills/browser/collection.mjs';

const viewport = { width: 1024, height: 768 };
const locale = 'en-US', timezoneId = 'Asia/Ho_Chi_Minh';
const scope = { role: 'guest', build: 'demo-v1', dataset: 'AB', viewport, locale, timezoneId };
const zero = { input: { status: '0' }, status: 200, rows: ['A'] };
const cases = [
  ['F01', { input: {}, status: 200, rows: ['A', 'B'] }, 'MATCH'],
  ['F02', zero, 'MATCH'],
  ['F03', { input: { status: 'abc' }, status: 400, field: 'status' }, 'MATCH'],
  ['drop-zero', zero, 'FE_REQUEST'], ['wrong-api', zero, 'API'],
  ['selector', zero, 'SELECTOR'], ['old-build', zero, 'STALE'],
];

test('React request, Go response and rendered list are checked independently', { timeout: 90000 }, async t => {
  const cwd = fileURLToPath(new URL('./filter/', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'aqe-filter-'));
  const exe = join(dir, 'filter' + (process.platform === 'win32' ? '.exe' : ''));
  const env = { ...process.env, GOWORK: 'off', GOPROXY: 'off', GOTOOLCHAIN: 'local', GOFLAGS: '' };
  let server;
  t.after(async () => {
    if (server && server.exitCode === null && !server.signalCode) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
    rmSync(dir, { recursive: true, force: true });
  });
  execFileSync('go', ['build', '-o', exe, '.'], { cwd, env, timeout: 60000 });
  server = spawn(exe, [], { cwd, env, stdio: ['ignore', 'pipe', 'inherit'] });
  const [origin] = await once(createInterface({ input: server.stdout }), 'line', { signal: AbortSignal.timeout(5000) });
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const urls = ['/react.js', '/dom.js', '/app.js', '/api', '/api?status=0', '/api?status=abc', '/wrong?status=0',
    ...cases.map(([id]) => '/' + id)].map(path => origin + path);
  const plan = cases.map(([id, expected]) => ({
    id, expected, url: origin + '/' + id, label: 'Results', endpoints: [origin + '/api', origin + '/wrong'],
  }));
  const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
  const observations = JSON.parse(execFileSync(process.execPath, [cli, 'browser-filter'], {
    input: JSON.stringify({ urls, scope, cases: plan }), encoding: 'utf8', timeout: 30000,
  }));
  assert.deepEqual(observations, cases.map(([id, , finding]) => ({ id, finding })));
});

test('the same approved request distinguishes an API defect, a rendering error and unstable data', () => {
  const expected = { status: 200, rows: ['A'] };
  const wrong = { status: 200, rows: ['B'] };
  const sample = { expected, requestMatches: true, response: expected, control: expected, rendered: ['A'] };
  const finding = changes => compareCollection({ ...sample, ...changes }).finding;
  assert.equal(finding({}), 'MATCH');
  assert.equal(finding({ response: wrong, control: wrong, rendered: ['B'] }), 'API');
  assert.equal(finding({ rendered: ['B'] }), 'FE_RENDER');
  assert.equal(finding({ response: wrong }), 'UNSTABLE');
  assert.equal(finding({ rendered: null }), 'SELECTOR');
  assert.equal(finding({ requestMatches: false, response: wrong, rendered: ['B'] }), 'FE_REQUEST');
  assert.equal(finding({ requestMatches: false, response: wrong, control: wrong }), 'INCONCLUSIVE');
});

test('collection plans observe empty, single, few and long lists without leaking values or assuming fixture headers', async t => {
  const commit = 'f'.repeat(40);
  const values = n => Array.from({ length: n }, (_, i) => 'PRIVATE_' + i);
  const hits = [];
  const server = createServer((req, res) => {
    hits.push(req.url);
    const n = Number(req.url.split('/').at(-1));
    if (req.url === '/health') return res.end(JSON.stringify({ commit }));
    if (req.url.startsWith('/api/')) return res.end(JSON.stringify({ items: values(n).map(title => ({ title })) }));
    res.setHeader('Content-Type', 'text/html');
    res.end(`<h1>Names</h1><ul aria-label="Entries"></ul><p role="status"></p><script>
      fetch('/api/${n}').then(r=>r.json()).then(({items})=>{
        if (!items.length) document.querySelector('[role=status]').textContent = 'No records';
        for (const {title} of items) {
          const li = document.createElement('li');
          li.textContent=title;
          document.querySelector('ul').append(li);
        }
      });
    </script>`);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const cases = [0, 1, 3, 80].map(n => ({
    id: 'list' + n, url: `${base}/page/${n}`, role: 'list', label: 'Entries', heading: 'Names',
    path: ['items'], key: 'title', emptyText: 'No records', requests: [`${base}/api/${n}`], control: `${base}/api/${n}`,
    expected: { status: 200, rows: values(n) },
  }));
  const buildUrl = base + '/health';
  const urls = [buildUrl, ...cases.flatMap(c => [c.url, c.control])];
  const plan = { urls, cases, scope, mode: 'collection', buildUrl, buildField: 'commit' };
  assert.throws(() => collectionPlan({ ...plan, urls: urls.slice(0, -1) }));
  assert.throws(() => collectionPlan({ ...plan, urls: [...urls, 'https://example.org/'] }));
  for (const label of [undefined, null, '', ' ', NaN, -1, 0]) {
    assert.throws(() => collectionPlan({ ...plan, cases: [{ ...cases[0], label }] }));
  }
  assert.equal(hits.length, 0);
  await assert.rejects(observeCollections(plan, '0'.repeat(40)), /BLOCKED/);
  assert.deepEqual(hits, ['/health']);
  const locked = collectionPlan(plan);
  const output = await observeCollections(plan);
  assert.equal(output.build, commit);
  assert.ok(!JSON.stringify(output).includes('PRIVATE'));
  for (const [i, result] of output.results.entries()) {
    assert.deepEqual(result.input, locked[i].input);
    assert.deepEqual(result.actual, locked[i].expected);
    assert.equal(result.finding, 'MATCH');
    assert.equal(hits.filter(url => url === new URL(cases[i].control).pathname).length, 2);
  }
  assert.equal(output.results.length, 4);
});

test('screen plans distinguish collapsed text, hidden cells and ambiguous detail fields', async t => {
  const title = 'PRIVATE   title';
  const server = createServer((req, res) => {
    if (req.url === '/health') return res.end(JSON.stringify({ commit: 'c'.repeat(40) }));
    if (req.url === '/api') return res.end(JSON.stringify({ title, items: [{ title }] }));
    res.setHeader('Content-Type', 'text/html');
    res.end(`<a href="/"><b></b></a><table><tr><td hidden>other</td>
      <td style="white-space:pre"></td></tr></table><p></p><p></p>
      <script>fetch('/api').then(r=>r.json()).then(({title})=>{
      for (const node of document.querySelectorAll('b,td:not([hidden]),p')) node.textContent=title;
    })</script>`);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/`;
  const control = url + 'api', buildUrl = url + 'health';
  const common = { path: ['items'], key: 'title', dom: true, whiteSpace: 'pre' };
  const screens = {
    links: { ...common, role: 'link', selector: 'b' },
    grid: { ...common, role: 'table', selector: 'td' },
    summary: { ...common, role: 'detail', selector: 'p', path: [] },
  };
  const cases = Object.keys(screens).map(screen => ({ id: screen, screen, url, control, requests: [control],
    expected: { status: 200, rows: [title] } }));
  const plan = { mode: 'collection', scope, screens, cases, urls: [url, control, buildUrl], buildUrl, buildField: 'commit' };
  for (const override of [{ screen: 'missing' }, { selector: 'body' }]) {
    assert.throws(() => collectionPlan({ ...plan, cases: [{ ...cases[0], ...override }] }));
  }
  const locked = collectionPlan(plan);
  const changed = structuredClone(plan);
  changed.screens.grid.selector = 'th';
  assert.notDeepEqual(collectionPlan(changed)[1].input, locked[1].input);
  const moved = JSON.parse(JSON.stringify(plan).replaceAll(url, 'http://127.0.0.1:65000/'));
  const original = scenarioKeys(plan).get('grid');
  const relocated = scenarioKeys(moved).get('grid');
  assert.equal(original.key, relocated.key);
  assert.notEqual(original.inputHash, relocated.inputHash);
  assert.notEqual(original.key, scenarioKeys(changed).get('grid').key);
  moved.cases[1].expected.rows = ['different'];
  assert.notEqual(original.key, scenarioKeys(moved).get('grid').key);
  const { results } = await observeCollections(plan);
  assert.deepEqual(results.map(r => r.finding), ['FE_RENDER', 'MATCH', 'SELECTOR']);
  assert.deepEqual(results[0].actual, { ...locked[0].expected, uiMatches: false, whiteSpaceMatches: false });
  assert.deepEqual(results[1].actual, locked[1].expected);
  assert.equal(results[2].actual.uiMatches, undefined);
  assert.ok(!JSON.stringify(results).includes('PRIVATE'));
});

test('stale or missing context prevents attribution, incorrect rendering is separate from API failure', () => {
  const sample = { ui: scope, api: { ...scope }, request: zero.input, displayed: 'Status: 0',
    response: { status: 200, rows: ['A'] }, rendered: { rows: ['B'] } };
  assert.equal(correlate({ scope, expected: zero, observation: sample }).finding, 'FE_RENDER');
  for (const field of Object.keys(scope)) {
    const observation = structuredClone(sample);
    delete observation.api[field];
    assert.equal(correlate({ scope, expected: zero, observation }).finding, 'STALE');
  }
});
