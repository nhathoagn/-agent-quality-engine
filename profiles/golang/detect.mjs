import { readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { nearest, regular } from '../manifest.mjs';

function unquote(token) {
  if (token.startsWith('"')) return JSON.parse(token);
  if (token.startsWith('`')) return token.slice(1, -1);
  return token;
}

function paths(file, directive) {
  const entries = [];
  let block = false;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const text = line.replace(/(?:^|\s)\/\/.*$/, '').trim();
    if (!text) continue;
    if (block && text === ')') {
      block = false;
      continue;
    }
    if (!block && text.split(/\s/, 1)[0] !== directive) continue;
    const value = block ? text : text.slice(directive.length).trim();
    if (!block && value === '(') block = true;
    else if (/^(?:"(?:[^"\\]|\\.)+"|[^\s()"`]+)$/.test(value)) entries.push(unquote(value));
    else throw Error('Invalid path directive');
  }
  if (block) throw Error('Unclosed directive');
  return entries;
}

function imports(file) {
  const source = readFileSync(file, 'utf8');
  const tokens = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|`[^`]*`|[\p{L}_][\p{L}\p{N}_]*|\S/gu;
  const names = [];
  let importing = false;
  let grouped = false;
  for (const [token] of source.matchAll(tokens)) {
    if (token.startsWith('//') || token.startsWith('/*')) continue;
    if (['func', 'type', 'var', 'const'].includes(token)) break;
    if (token === 'import') importing = true;
    else if (importing && token === '(') grouped = true;
    else if (token === ')') grouped = importing = false;
    else if (importing && (token.startsWith('"') || token.startsWith('`'))) {
      names.push(unquote(token));
      importing = grouped;
    }
  }
  return names;
}

export function detect(file, root) {
  if (typeof file !== 'string' || !file.endsWith('.go') || /^[._]/.test(basename(file))) {
    return { status: 'unsupported', reason: 'not-go-source' };
  }
  try {
    if (!regular(file)) return { status: 'blocked', reason: 'missing-source' };
    const source = realpathSync(file);
    const packageDir = dirname(source);
    const manifest = nearest(packageDir, 'go.mod', root);
    if (!manifest) return { status: 'blocked', reason: 'missing-module' };
    const moduleDir = dirname(manifest);
    const modules = paths(manifest, 'module');
    if (modules.length !== 1 || !/^[\w.~+-]+(?:\/[\w.~+-]+)*$/.test(modules[0])) {
      return { status: 'blocked', reason: 'invalid-module' };
    }
    const workspace = process.env.GOWORK === 'off' ? null : nearest(packageDir, 'go.work', root);
    if (process.env.GOWORK && !['auto', 'off'].includes(process.env.GOWORK) && process.env.GOWORK !== workspace) {
      return { status: 'blocked', reason: 'workspace-override' };
    }
    if (workspace && !paths(workspace, 'use').some(path => relative(moduleDir, resolve(dirname(workspace), path)) === '')) {
      return { status: 'blocked', reason: 'outside-workspace' };
    }
    const subdir = relative(moduleDir, packageDir).split(sep).join('/');
    const config = ['.golangci.yml', '.golangci.yaml', '.golangci.toml', '.golangci.json', 'Makefile']
      .map(name => join(moduleDir, name)).filter(regular);
    return {
      status: 'ready', module: modules[0], moduleDir, workspace, packageDir,
      package: subdir ? `${modules[0]}/${subdir}` : modules[0], imports: imports(source), config,
    };
  } catch {
    return { status: 'blocked', reason: 'unreadable-source-or-config' };
  }
}
