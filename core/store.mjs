import { execFileSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { id, normalize } from './events.mjs';
import { parseFeedback, registration } from './feedback.mjs';
import { lockOracle } from './oracle.mjs';
import { exclusive, latest } from './checkpoint.mjs';
import { pilotConditions } from './rollout.mjs';

const lifetime = 30 * 86400000;
const base = join(realpathSync(homedir()), '.aqe', 'runs');
const validId = value => /^[a-f0-9]{32}$/.test(value);
const statuses = ['open', 'cancel', 'done'];

function workspace() {
  const cwd = realpathSync(process.cwd());
  let root = cwd;
  let repo = cwd;
  try {
    const paths = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir', '--show-toplevel'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000,
    }).trimEnd().split(/\r?\n/);
    repo = realpathSync(paths[0]);
    root = realpathSync(paths[1]);
  } catch (error) {
    if (error.status !== 128 && error.code !== 'ENOENT') throw error;
  }
  const outside = relative(root, base);
  if (!isAbsolute(outside) && !outside.startsWith('..' + sep)) throw Error('Observation store must be outside the project');
  return { root, keys: [id(repo), id(root)] };
}

function scope() {
  return workspace().keys;
}

function publish(dir, name, data) {
  const tmp = join(dirname(dir), id() + '.tmp');
  writeFileSync(tmp, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
  try {
    linkSync(tmp, join(dir, name));
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  } finally {
    rmSync(tmp);
  }
}

function read(dir, file) {
  const value = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  if (value?.version !== 1) throw Error('Unsupported observation version');
  return value;
}

function locate(token, context) {
  const keys = token.split('.');
  if (keys.length !== 4 || !keys.every(validId)) throw Error('Invalid token');
  const [repo, tree, runId, attemptId] = keys;
  if (context) {
    if (!isAbsolute(context)) throw Error('Missing absolute workspace');
    let path = realpathSync(context);
    while (id(path) !== tree) {
      const parent = dirname(path);
      if (parent === path) throw Error('Wrong worktree');
      path = parent;
    }
  } else if (scope().join('.') !== repo + '.' + tree) throw Error('Wrong project');
  const dir = join(base, repo, tree, runId);
  if (resolve(realpathSync(dir)) !== resolve(dir)) throw Error('Unexpected store location');
  const run = read(dir, 'run.json');
  if (run.runId !== runId || Date.now() >= run.expiresAt) throw Error('Expired or invalid run');
  const status = statuses.find(name => existsSync(join(dir, name)));
  if (!status) throw Error('Incomplete run');
  const records = join(dir, status);
  const attempt = read(records, attemptId + '.json');
  if (attempt.attemptId !== attemptId) throw Error('Invalid attempt');
  return { dir, records, run, attempt, status };
}

function addAttempt(dir, run, phase, parentId) {
  const attempt = { version: 1, attemptId: id(), parentId, phase, at: Date.now() };
  publish(join(dir, 'open'), attempt.attemptId + '.json', attempt);
  const token = [run.repo, run.tree, run.runId, attempt.attemptId].join('.');
  return { ...run, ...attempt, token };
}

export function start(ticket, metadata) {
  const [repo, tree] = scope();
  const run = { version: 1, repo, tree, taskId: ticket ? id(repo, ticket) : id(), runId: id(), expiresAt: Date.now() + lifetime };
  if (metadata !== undefined) {
    if (!ticket?.trim()) throw Error('Ticket required');
    const { oracle, conditions, ...group } = metadata;
    run.registration = registration(group);
    if (conditions !== undefined) {
      if (group.dataset !== 'demo' || !run.registration.modelId) throw Error('Expected versioned demo');
      run.conditions = pilotConditions(conditions);
    }
    if (oracle !== undefined) run.oracle = lockOracle(oracle);
  }
  const dir = join(base, repo, tree, run.runId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (resolve(realpathSync(dir)) !== resolve(dir)) throw Error('Unexpected store location');
  mkdirSync(join(dir, 'open'), { mode: 0o700 });
  publish(dir, 'run.json', run);
  return addAttempt(dir, run, 'before', null);
}

export function nextAttempt(token, phase) {
  if (!['after', 'retry', 'rework'].includes(phase)) throw Error('Invalid phase');
  const { dir, run, attempt, status, records } = locate(token);
  if (status !== 'open' || latest(records)) throw Error('Closed or coordinated run');
  return addAttempt(dir, run, phase, attempt.attemptId);
}

export function stop(token, reason = 'done') {
  if (!['cancel', 'done'].includes(reason)) throw Error('Invalid reason');
  const { dir, records, status } = locate(token);
  if (status === 'open') {
    if (latest(records) && reason === 'done') throw Error('Finish through coordinator');
    renameSync(records, join(dir, reason));
  }
  return { status: status === 'open' ? reason : status };
}

export function record(token, host, event, input) {
  const data = normalize(host, event, input);
  if (!data || !input.cwd) return;
  const { records, attempt, status } = locate(token, input.cwd);
  if (status !== 'open') return;
  const state = latest(records);
  if (state || input.handoffId) {
    if (!state?.active?.acknowledged || state.host !== host || state.activeToken !== token ||
        state.active.handoffId !== input.handoffId) return;
    data.handoffId = state.active.handoffId;
    data.id = id(data.handoffId, data.id);
  }
  publish(records, attempt.attemptId + '.' + data.id + '.json', data);
}

export function qaFiles(token, state) {
  const { run, records, attempt, status } = locate(token);
  if (!run.oracle || status !== state || attempt.phase === 'before') throw Error('Invalid QA attempt');
  const { attemptId } = attempt;
  const name = (step, key) => {
    if (!validId(key) || !['begin', 'capture', 'approval'].includes(step)) throw Error('Invalid QA key');
    return 'qa-' + key + '-' + step + '.json';
  };
  return {
    oracle: run.oracle, attemptId,
    get(step, key = attemptId) {
      const file = name(step, key);
      return existsSync(join(records, file)) ? read(records, file) : null;
    },
    save(step, data) {
      const file = name(step, attemptId);
      const entry = { ...data, version: 1, entryId: id() };
      publish(records, file, entry);
      if (read(records, file).entryId !== entry.entryId) throw Error('QA step already recorded');
      return data;
    },
  };
}

function readFeedback(dir) {
  return readdirSync(dir)
    .filter(name => /^feedback-[1-9]\d*\.json$/.test(name))
    .map(name => read(dir, name))
    .sort((a, b) => a.revision - b.revision);
}

export function feedback(token, input) {
  const { dir, run, status } = locate(token);
  if (!run.registration || status === 'open') throw Error('Expected a stopped registered run');
  const snapshot = parseFeedback(input);
  if (snapshot.closedAt < Math.floor(run.registration.at / 86400000) * 86400000) {
    throw Error('Closure predates registration');
  }
  const name = 'feedback-' + snapshot.revision + '.json';
  if (snapshot.revision > 1 && !existsSync(join(dir, 'feedback-' + (snapshot.revision - 1) + '.json'))) {
    throw Error('Missing previous revision');
  }
  const digest = id(snapshot);
  publish(dir, name, { version: 1, at: Date.now(), digest, ...snapshot });
  const saved = read(dir, name);
  if (saved.digest !== digest) throw Error('Revision conflict');
  return { revision: saved.revision, at: saved.at, source: 'self-reported' };
}

export function history(token) {
  const { dir, run, records, status } = locate(token);
  const attempts = new Map();
  const events = [];
  for (const name of readdirSync(records)) {
    if (!/^[a-f0-9]{32}(\.[a-f0-9]{32})?\.json$/.test(name)) continue;
    const [attemptId, part] = name.split('.');
    const row = read(records, name);
    if (part === 'json') attempts.set(attemptId, { ...row, events: [] });
    else events.push({ attemptId, row });
  }
  events.sort((a, b) => a.row.at - b.row.at);
  for (const { attemptId, row } of events) attempts.get(attemptId).events.push(row);
  const checkpoint = latest(records);
  if (checkpoint) run.coordination = { ...checkpoint, status, active: status === 'open' ? checkpoint.active : null };
  return { ...run, status, attempts: [...attempts.values()].sort((a, b) => a.at - b.at),
    ...(run.registration ? { feedback: readFeedback(dir) } : {}) };
}

function* worktreeRuns([repo, tree] = scope()) {
  const dir = join(base, repo, tree);
  if (!existsSync(dir)) return;
  if (resolve(realpathSync(dir)) !== resolve(dir)) throw Error('Unexpected store location');
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !validId(entry.name)) continue;
    const path = join(dir, entry.name);
    if (!existsSync(join(path, 'run.json'))) continue;
    const run = read(path, 'run.json');
    if (run.runId === entry.name && run.repo === repo && run.tree === tree) yield { path, run };
  }
}

export function coordination(token, update, write = true) {
  const { dir, run, attempt, records, status } = locate(token);
  if (!run.registration) throw Error('Registration required');
  if (!update) {
    const state = latest(records);
    if (!state) throw Error('Missing checkpoint');
    return { ...state, status, active: status === 'open' ? state.active : null };
  }
  if (status !== 'open') throw Error('Closed run');
  const { root, keys } = workspace();
  if (!write) return update({ run, root });
  return exclusive(dir, () => {
    const current = latest(records);
    const revision = (current?.revision ?? 0) + 1;
    const writerBusy = () => {
      for (const item of worktreeRuns(keys)) {
        if (item.path === dir || item.run.expiresAt <= Date.now()) continue;
        if (latest(join(item.path, 'open'))?.active?.access === 'write') return true;
      }
      return false;
    };
    const advance = phase => {
      const parent = current?.activeToken.split('.').at(-1) ?? attempt.attemptId;
      if (!current && readdirSync(records).some(name => /^[a-f0-9]{32}\.json$/.test(name) && name !== parent + '.json')) {
        throw Error('Initialize before implementation');
      }
      return addAttempt(dir, run, phase, parent).token;
    };
    const next = update({ root, run, attempt, current, advance, writerBusy });
    const state = { ...next, version: 1, revision, at: Date.now() };
    publish(records, 'coord-' + revision + '.json', state);
    if (state.status !== 'open') renameSync(records, join(dir, state.status));
    return state;
  });
}

function measuredRun(path, run) {
  const status = statuses.find(name => existsSync(join(path, name))) ?? 'incomplete';
  const records = join(path, status);
  const attempts = status === 'incomplete' ? [] : readdirSync(records)
    .filter(name => /^[a-f0-9]{32}\.json$/.test(name))
    .map(name => read(records, name));
  const checkpoint = latest(records);
  if (checkpoint) run.registration.team = checkpoint.plan.roles.length > 1 ? 'split' : 'solo';
  if (checkpoint?.plan.pilot) run.pilot = checkpoint.plan.pilot;
  return { ...run, status, attempts, feedback: readFeedback(path) };
}

export function baselineRuns(dataset, now) {
  const runs = [];
  for (const { path, run } of worktreeRuns()) {
    if (run.registration?.dataset !== dataset) continue;
    runs.push(run.expiresAt <= now ? { expired: true } : measuredRun(path, run));
  }
  return runs;
}

export function pilotBook() {
  const [repo] = scope();
  const dir = join(base, repo);
  const entries = [], runs = [];
  if (existsSync(dir)) {
    if (resolve(realpathSync(dir)) !== resolve(dir)) throw Error('Unexpected pilot location');
    const files = readdirSync(dir, { withFileTypes: true });
    const count = files.filter(f => /^pilot-\d+\.json$/.test(f.name)).length;
    for (let i = 1; i <= count; i++) entries.push(read(dir, 'pilot-' + i + '.json'));
    for (const file of files) {
      if (!file.isDirectory() || !validId(file.name)) continue;
      for (const { path, run } of worktreeRuns([repo, file.name])) {
        if (run.registration?.dataset !== 'demo') continue;
        runs.push(run.expiresAt <= Date.now() ? { taskId: run.taskId, expired: true } : measuredRun(path, run));
      }
    }
  }
  const index = entries.length + 1;
  return { repo, entries, runs, append(entry) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (resolve(realpathSync(dir)) !== resolve(dir)) throw Error('Unexpected pilot location');
    const file = 'pilot-' + index + '.json';
    const entryId = id();
    publish(dir, file, { ...entry, version: 1, entryId });
    if (read(dir, file).entryId !== entryId) throw Error('Concurrent decision');
  } };
}

export function prune() {
  let removed = 0;
  for (const { path, run } of worktreeRuns()) {
    if (run.expiresAt <= Date.now()) {
      rmSync(path, { recursive: true });
      removed++;
    }
  }
  return { removed };
}
