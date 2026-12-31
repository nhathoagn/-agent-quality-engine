import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { detect } from '../profiles/golang/detect.mjs';

function project(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'aqe-tree-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return (name, content) => {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    return path;
  };
}

test('selects the actual workspace member and imports, not the Git root or React sibling', t => {
  const put = project(t);
  put('.git/HEAD', '');
  const work = put('go.work', 'go 1.23\nuse (\n ./one\n "./two api" // selected\n)\n');
  put('one/go.mod', 'module example.org/one');
  const mod = put('two api/go.mod', 'module example.org/two/v2 // service\ngo 1.23');
  const lint = put('two api/.golangci.yml', '');
  const file = put('two api/internal/http/api.go', `package api
// import "wrong"
import (
  web "net/http"
  /* "also-wrong" */ _ "example.org/one/db"
)
import "context"
var text = \`import "unrelated"\``);
  assert.deepEqual(detect(file), {
    status: 'ready', module: 'example.org/two/v2', moduleDir: dirname(mod), workspace: work,
    package: 'example.org/two/v2/internal/http', packageDir: dirname(file),
    imports: ['net/http', 'example.org/one/db', 'context'], config: [lint],
  });
  assert.equal(detect(put('web/app.tsx', '')).status, 'unsupported');
});

test('nested module must be an explicit member of the nearest workspace', t => {
  const put = project(t);
  put('go.work', 'go 1.23\nuse ./svc\n');
  put('svc/go.mod', 'module example.org/svc');
  put('svc/lib/go.mod', 'module example.org/lib');
  const file = put('svc/lib/data_test.go', 'package lib_test');
  assert.equal(detect(file).status, 'blocked');
  const workspace = put('svc/go.work', 'go 1.23\nuse ./lib\n');
  assert.equal(detect(file).workspace, workspace);
  assert.equal(detect(file).package, 'example.org/lib');
});

test('no module, invalid manifest or non-Go target does not fall back to a parent package', t => {
  const put = project(t);
  assert.equal(detect(put('ui/app.jsx', '')).status, 'unsupported');
  assert.notEqual(detect(put('orphan/app.go', 'package orphan')).status, 'ready');
  put('go.mod', 'module example.org/root');
  put('broken/go.mod', 'go 1.22');
  assert.equal(detect(put('broken/pkg/app.go', 'package pkg')).status, 'blocked');
});
