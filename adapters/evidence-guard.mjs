import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { digest } from '../core/oracle.mjs';

function git(...args) {
  return execFileSync('git', ['--no-optional-locks', ...args], {
    stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000, maxBuffer: 16 * 1024 * 1024,
  });
}

const diff = ['diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none'];

export function workspace() {
  try {
    if (git('ls-files', '--others', '--exclude-standard', '-z', '--', ':/').length) return null;
    const head = git('rev-parse', '--verify', '--quiet', 'HEAD').toString().trim();
    return fingerprint(head);
  } catch (error) {
    if (error.status === 1) return fingerprint(null);
    return null;
  }
}

function fingerprint(head) {
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const index = hash(git('ls-files', '--stage', '-z', '--full-name', '--', ':/'));
  const changes = hash(git(...diff, '--binary', '--', ':/'));
  return digest({ head, index, changes });
}

function receipts() {
  try {
    const dir = git('rev-parse', '--absolute-git-dir').toString().trim();
    const file = join(dir, 'evidence-guard.json');
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) return {};
    const data = JSON.parse(readFileSync(file, 'utf8'));
    return data.version === 1 && data.checks ? data.checks : {};
  } catch {
    return {};
  }
}

function matchesTree(tree) {
  if (typeof tree !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(tree)) return false;
  try {
    git(...diff, '--quiet', tree, '--', ':/');
    return true;
  } catch {
    return false;
  }
}

export function execution(oracle, begin) {
  const revision = workspace();
  const checks = Object.create(null);
  if (!revision || revision !== begin.revision) return { revision: null, checks };
  const stored = receipts();
  const trees = new Map();
  for (const requirement of oracle.requirements) {
    for (const item of requirement.cases) {
      const receipt = Object.hasOwn(stored, item.check) ? stored[item.check] : null;
      if (!receipt || receipt.name !== item.check || typeof receipt.command !== 'string') continue;
      const { name, command, treeHash, timestamp, exitCode, passed } = receipt;
      const at = Date.parse(timestamp);
      if (!(at >= begin.at && at <= Date.now()) || passed !== true || exitCode !== 0) continue;
      if (!trees.has(treeHash)) trees.set(treeHash, matchesTree(treeHash));
      if (trees.get(treeHash)) checks[name] = {
        valid: true, command: digest(command), id: digest({ name, command, treeHash, timestamp, exitCode, passed }),
      };
    }
  }
  return { revision, checks };
}
