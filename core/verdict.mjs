import { digest, unique } from './oracle.mjs';

function inspect(item, row, check, matches) {
  const execution = Boolean(check?.valid && check.command === item.command);
  const result = { id: item.id, execution, receipt: execution ? check.id : null, assertions: [], business: 'UNKNOWN' };
  if (row?.kind === 'blocked') return { ...result, outcome: 'BLOCKED' };
  if (row?.kind !== 'real' || !Object.hasOwn(row, 'input') || digest(row.input) !== item.input ||
      !row.actual || typeof row.actual !== 'object' || Array.isArray(row.actual)) return { ...result, outcome: 'UNKNOWN' };
  if (['MATCH', 'FE_REQUEST', 'API', 'FE_RENDER', 'INCONCLUSIVE', 'SELECTOR'].includes(row.finding) &&
      typeof row.controlMatches === 'boolean') {
    result.finding = row.finding;
    result.controlMatches = row.controlMatches;
  }
  let outcome = 'PASS';
  for (const { name, hash } of item.expected) {
    const actual = Object.hasOwn(row.actual, name) ? digest(row.actual[name]) : null;
    const status = !actual ? 'UNKNOWN' : actual === hash ? 'PASS' : 'FAIL';
    result.assertions.push({ name, actual, status });
    if (status === 'FAIL' || outcome === 'PASS') outcome = status;
  }
  return { ...result, business: outcome, outcome: execution && matches ? outcome : 'UNKNOWN' };
}

export function capture(oracle, input, snapshot) {
  const rows = unique(input.results);
  const artifact = oracle.artifact ? snapshot.artifact ?? 'UNAVAILABLE' : undefined;
  const runtime = typeof input.build === 'string' && input.build === (oracle.artifact?.commit ?? snapshot.revision);
  const environment = input.environment === oracle.environment;
  const matches = Boolean(snapshot.revision && runtime && environment && (!oracle.artifact || artifact === 'MATCH'));
  const cases = oracle.requirements.flatMap(r => r.cases.map(item => {
    const row = rows.get(item.id);
    rows.delete(item.id);
    return inspect(item, row, snapshot.checks[item.check], matches);
  }));
  if (rows.size) throw Error('Unexpected case');
  return { revision: snapshot.revision, evidence: digest(input), cases,
    provenance: { workspace: Boolean(snapshot.revision), environment, runtime, ...(oracle.artifact && { artifact }) } };
}

function aggregate(states) {
  if (!states.length) return 'UNKNOWN';
  return ['FAIL', 'BLOCKED', 'UNKNOWN', 'PASS'].find(status => states.includes(status));
}

export function evaluate(oracle, captures, verified) {
  const current = captures.at(-1);
  const previous = new Map();
  for (const prior of captures.slice(0, -1)) {
    if (prior.revision !== current.revision) continue;
    for (const item of prior.cases) {
      if (!['FAIL', 'PASS'].includes(item.outcome)) continue;
      const old = previous.get(item.id);
      previous.set(item.id, old && old !== item.outcome ? 'conflict' : item.outcome);
    }
  }
  const index = unique(current?.cases ?? []);
  const requirements = oracle.requirements.map(r => {
    const cases = r.cases.map(({ id }) => {
      const item = index.get(id) ?? { id, execution: false, assertions: [], outcome: 'UNKNOWN' };
      const retryConflict = previous.has(id) && previous.get(id) !== item.outcome;
      const outcome = r.blocked ? 'BLOCKED' : retryConflict ? 'UNKNOWN' : item.outcome;
      return { ...item, retryConflict, outcome };
    });
    return { id: r.id, cases, outcome: r.blocked ? 'BLOCKED' : aggregate(cases.map(c => c.outcome)) };
  });
  const observed = aggregate(requirements.map(r => r.outcome));
  const checked = requirements.filter((r, i) => !oracle.requirements[i].blocked && r.cases.length &&
    r.cases.every(c => ['PASS', 'FAIL'].includes(c.outcome) && c.assertions.every(a => a.status !== 'UNKNOWN'))).length;
  const verdict = !verified && ['PASS', 'FAIL'].includes(observed) ? 'BLOCKED' : observed;
  const business = aggregate(requirements.map(r => aggregate(r.cases.map(c => c.business ?? 'UNKNOWN'))));
  return { business, observed, verdict, provenance: current?.provenance,
    coverage: { checked, total: requirements.length }, requirements };
}
