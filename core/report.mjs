import { summarize } from './metrics.mjs';

export function report(runs, dataset = 'live') {
  if (!['live', 'demo'].includes(dataset)) throw Error('Invalid dataset');
  const selected = runs.filter(r => r.registration?.dataset === dataset)
    .sort((a, b) => a.registration.at - b.registration.at || a.runId.localeCompare(b.runId));
  const first = new Map();
  const groups = new Map();
  for (const run of selected) {
    if (!first.has(run.taskId)) first.set(run.taskId, run);
    const { at, ...dimensions } = run.registration;
    const key = JSON.stringify(dimensions);
    if (!groups.has(key)) groups.set(key, { dimensions, members: new Map() });
    const { members } = groups.get(key);
    if (!members.has(run.taskId)) members.set(run.taskId, run);
  }
  return {
    dataset, source: 'self-reported', verified: null,
    expiredRuns: runs.filter(r => r.expired).length,
    additionalRuns: selected.length - first.size,
    overall: summarize([...first.values()]),
    cohorts: [...groups.values()].map(({ dimensions, members }) => ({
      ...dimensions, metrics: summarize([...members.values()]),
    })),
  };
}
