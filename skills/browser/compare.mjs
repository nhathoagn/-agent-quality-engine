const runStatuses = ['passed', 'failed', 'timedout', 'interrupted'];
const testStatuses = ['passed', 'failed', 'timedOut', 'skipped', 'interrupted'];

function invalid() {
  throw Error('Invalid browser evidence');
}

function collect(groups, run, side) {
  if (run?.version !== 1 || Object.keys(run).length !== 3 || !runStatuses.includes(run.status)
    || !Array.isArray(run.attempts)) invalid();
  for (const attempt of run.attempts) {
    const { project, case: id, input, title, retry, status } = attempt;
    if (Object.keys(attempt).length !== 6 || !testStatuses.includes(status)
      || ![project, id, input, title].every(value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value))) invalid();
    const key = `${project}:${id}:${input}`;
    if (!groups.has(key)) groups.set(key, { project, case: id, input, before: [], after: [] });
    const attempts = groups.get(key)[side];
    if (retry !== attempts.length || (retry && title !== attempts[0].title)) invalid();
    attempts.push({ title, retry, status });
  }
}

function outcome(attempts) {
  const statuses = new Set(attempts.map(attempt => attempt.status));
  if (statuses.has('skipped') || statuses.has('interrupted')) return 'unknown';
  if (statuses.has('passed')) return statuses.size > 1 ? 'flaky' : 'passed';
  return 'failed';
}

function classify({ before, after }) {
  if (!before.length) return 'added';
  if (!after.length) return 'missing';
  const from = outcome(before);
  const to = outcome(after);
  if (from === 'flaky' || to === 'flaky') return 'flaky';
  if (from === 'unknown' || to === 'unknown') return 'unknown';
  if (from !== to) return to === 'failed' ? 'regressed' : 'improved';
  return before[0].title === after[0].title ? 'unchanged' : 'renamed';
}

export function compare(before, after) {
  const groups = new Map();
  collect(groups, before, 'before');
  collect(groups, after, 'after');
  const cases = [...groups.values()];
  for (const row of cases) row.state = classify(row);
  return { beforeStatus: before.status, afterStatus: after.status, cases };
}
