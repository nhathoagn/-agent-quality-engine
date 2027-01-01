import { identifier, unique } from './oracle.mjs';

const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const outcomes = ['PASS', 'FAIL', 'BLOCKED', 'UNKNOWN'];

function index(report, scenarios) {
  if (report.version !== 1 || !['demo', 'live'].includes(report.dataset) ||
      !Number.isSafeInteger(report.oracleVersion) || report.oracleVersion < 1) throw Error('Invalid report');
  const cases = new Map();
  for (const requirement of unique(report.requirements).values()) {
    for (const item of unique(requirement.cases).values()) {
      if (cases.has(item.id) || !outcomes.includes(item.outcome) || !hash(item.contract) || !hash(item.inputHash)) {
        throw Error('Invalid case evidence');
      }
      const scenario = scenarios?.get(item.id);
      if (scenarios && scenario?.inputHash !== item.inputHash) throw Error('Plan mismatch');
      const checks = uniqueAssertions(item.assertions);
      const complete = item.execution === true && item.retryConflict === false && report.approvalStatus !== 'STALE_EVIDENCE' &&
        checks.length > 0 && checks.every(a => ['PASS', 'FAIL'].includes(a.status)) &&
        item.outcome === (checks.some(a => a.status === 'FAIL') ? 'FAIL' : 'PASS');
      cases.set(item.id, { requirement: requirement.id, contract: item.contract, input: scenario?.key ?? item.inputHash,
        outcome: complete ? item.outcome : 'UNKNOWN' });
    }
  }
  if (scenarios && scenarios.size !== cases.size) throw Error('Incomplete plan');
  return cases;
}

function uniqueAssertions(assertions) {
  if (!Array.isArray(assertions) || assertions.length > 1000 ||
      new Set(assertions.map(a => identifier(a.name))).size !== assertions.length) throw Error('Invalid assertions');
  return assertions;
}

function change(left, right) {
  if (!left) return 'added';
  if (!right) return 'missing';
  if (left.requirement !== right.requirement || left.contract !== right.contract || left.input !== right.input) return 'changed';
  if (left.outcome === 'UNKNOWN' || right.outcome === 'UNKNOWN') return 'unknown';
  if (left.outcome === right.outcome) return 'unchanged';
  return right.outcome === 'PASS' ? 'improved' : 'regressed';
}

export function compareTickets(before, after, beforeScenarios, afterScenarios) {
  const fields = ['ticket', 'dataset', 'environment', 'profile', 'kind', 'host', 'hostVersion', 'mode'];
  if (fields.some(key => identifier(before[key]) !== after[key]) || before.oracleVersion !== after.oracleVersion ||
      Boolean(beforeScenarios) !== Boolean(afterScenarios)) throw Error('Incompatible reports');
  const left = index(before, beforeScenarios);
  const right = index(after, afterScenarios);
  const counts = { improved: 0, regressed: 0, unchanged: 0, added: 0, missing: 0, changed: 0, unknown: 0 };
  const cases = [];
  for (const id of new Set([...left.keys(), ...right.keys()])) {
    const a = left.get(id), b = right.get(id);
    const state = change(a, b);
    counts[state]++;
    cases.push({ id, before: a?.outcome ?? null, after: b?.outcome ?? null, state });
  }
  return { version: 1, ticket: before.ticket, dataset: before.dataset, basis: 'observed', counts, cases };
}

export function comparisonMarkdown({ ticket, dataset, counts, cases }) {
  return [`# QA · ${ticket} · ${dataset}`, '', 'So sánh quan sát, không phải phê duyệt.', '',
    Object.entries(counts).map(([key, count]) => `${key}: ${count}`).join(' · '), '',
    '| Case | Trước | Sau | Thay đổi |', '|---|---|---|---|',
    ...cases.map(c => `| ${c.id} | ${c.before ?? '—'} | ${c.after ?? '—'} | ${c.state} |`)].join('\n');
}
