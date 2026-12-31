import { approval } from './approval.mjs';
import { identifier } from './oracle.mjs';

const fields = ['type', 'repo', 'taskId', 'cause', 'evidence', 'outcome', 'profile', 'dataset'];
const validId = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);

export function adjudication(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== fields.length || !fields.every(key => Object.hasOwn(input, key))) {
    throw Error('Invalid adjudication fields');
  }
  const { type, repo, taskId, cause, evidence, outcome, profile, dataset } = input;
  if (type !== 'adjudication' || !validId(repo) || !validId(taskId) ||
      typeof evidence !== 'string' || !/^[a-f0-9]{64}$/.test(evidence) ||
      !['FAIL', 'PASS', 'UNKNOWN', 'BLOCKED'].includes(outcome) ||
      !['go', 'react', 'laravel', 'fullstack', 'other'].includes(profile) || !['demo', 'live'].includes(dataset)) {
    throw Error('Invalid adjudication');
  }
  return { type, repo, taskId, cause: identifier(cause), evidence, outcome, profile, dataset };
}

export function investigate(records, cause, scope, trusted) {
  const tickets = new Set();
  const evidence = new Set();
  for (const record of records) {
    let decision;
    try {
      decision = adjudication(record?.decision);
      if (decision.outcome !== 'FAIL' || decision.cause !== cause || decision.repo !== scope?.repo ||
          decision.profile !== scope.profile || decision.dataset !== scope.dataset ||
          !record.proof || !approval(decision, record.proof, trusted).verified) continue;
    } catch {
      continue;
    }
    tickets.add(decision.taskId);
    evidence.add(decision.evidence);
  }
  return { status: tickets.size >= 3 ? 'investigate' : 'insufficient',
    tickets: [...tickets].sort(), evidence: [...evidence].sort() };
}
