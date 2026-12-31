import { unique } from '../../core/oracle.mjs';

function indexMappings(mappings) {
  const packages = new Map();
  for (const { id, package: path, test } of unique(mappings).values()) {
    if (![path, test].every(s => typeof s === 'string' && s && !/\s/.test(s))) throw Error('Invalid Go target');
    if (!packages.has(path)) packages.set(path, { tests: new Map() });
    const { tests } = packages.get(path);
    if (tests.has(test)) throw Error('Duplicate Go target');
    tests.set(test, { id });
  }
  return packages;
}

function record(pkg, { Action: action, Test: name, FailedBuild }) {
  const target = name === undefined ? pkg : pkg.tests.get(name);
  if (!target) return;
  if (pkg.end || target.end) target.invalid = true;
  if (action === 'start' || action === 'run') {
    if (target.started || action !== (target === pkg ? 'start' : 'run')) target.invalid = true;
    target.started = true;
  } else if (['pass', 'fail', 'skip'].includes(action)) {
    target.end = action;
    if (FailedBuild) pkg.buildFailed = true;
  } else if (!['pause', 'cont', 'bench'].includes(action)) {
    target.invalid = true;
  }
}

function assess(pkg, test, malformed) {
  if (malformed) return ['UNKNOWN', 'invalid-stream'];
  if (pkg.invalid || test.invalid) return ['UNKNOWN', 'ambiguous-events'];
  if (pkg.buildFailed) return ['BLOCKED', 'build-failed'];
  if (test.started && test.end === 'fail') return ['FAIL', 'test-failed'];
  if (test.end === 'skip' || pkg.end === 'skip') return ['UNKNOWN', 'skipped'];
  if (pkg.end === 'fail') return ['BLOCKED', 'package-failed'];
  if (!test.started || test.end !== 'pass') return ['UNKNOWN', 'missing-test'];
  if (pkg.end !== 'pass') return ['UNKNOWN', 'incomplete-package'];
  return ['PASS', 'test-passed'];
}

export function results(lines, mappings) {
  if (typeof lines !== 'string') throw Error('Expected Go JSON lines');
  const packages = indexMappings(mappings);
  let malformed = false;
  for (const line of lines.split('\n')) {
    if (!line.trim()) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      malformed = true;
      break;
    }
    if (event?.Action === 'build-output' || event?.Action === 'output') continue;
    if (event?.Action === 'build-fail') {
      const pkg = packages.get(event.ImportPath);
      if (pkg) pkg.buildFailed = true;
      continue;
    }
    if (typeof event?.Action !== 'string' || typeof event.Package !== 'string' ||
        (Object.hasOwn(event, 'Test') && (typeof event.Test !== 'string' || !event.Test))) {
      malformed = true;
      break;
    }
    const pkg = packages.get(event.Package);
    if (pkg) record(pkg, event);
  }
  let passed = 0;
  const cases = mappings.map(({ package: path, test }) => {
    const pkg = packages.get(path);
    const item = pkg.tests.get(test);
    const [outcome, reason] = assess(pkg, item, malformed);
    if (outcome === 'PASS') passed++;
    return { id: item.id, outcome, reason };
  });
  return { cases, passed };
}
