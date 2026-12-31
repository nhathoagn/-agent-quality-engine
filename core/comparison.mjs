import { summarize } from './metrics.mjs';

const arms = ['control', 'candidate'];
export const registrationKeys = ['host', 'hostVersion', 'mode', 'profile', 'kind', 'difficulty', 'modelId', 'dataset'];
export const conditionKeys = ['skills', 'tools', 'permissions', 'revision', 'input', 'environment'];
const scopeKeys = [...registrationKeys, ...conditionKeys];
const requiredCounts = ['reviewMinutes', 'costMicros', 'coverageChecked', 'coverageTotal', 'severeDefects',
  'safetyViolations', 'pending'];

function exactKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function assignments(groups, excluded) {
  if (!exactKeys(groups, arms)) return null;
  const membership = new Map();
  for (const [arm, ids] of [['excluded', excluded], ['control', groups.control], ['candidate', groups.candidate]]) {
    if (!Array.isArray(ids)) return null;
    for (const id of ids) {
      if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id) || membership.has(id)) return null;
      membership.set(id, arm);
    }
  }
  return membership;
}

export function validateGroups(groups, excluded) {
  if (!assignments(groups, excluded)) throw Error('Invalid or overlapping comparison groups');
}

function assess(rows, arm, reasons) {
  const summary = summarize(rows);
  if (summary.tasks < 30) reasons.add(`${arm}: insufficient sample`);
  if (summary.reopened.denominator !== summary.tasks) reasons.add(`${arm}: incomplete or unresolved 14-day follow-up`);
  if (summary.costPerDeliveryMicros === null) reasons.add(`${arm}: missing cost per delivery`);
  if (summary.pending.numerator) reasons.add(`${arm}: pending adjudication`);
  return summary;
}

export function compare(groups, runs, scope) {
  const membership = assignments(groups, []);
  const reasons = new Set();
  if (!membership) reasons.add('invalid groups');
  else if (groups.control.length !== groups.candidate.length) reasons.add('unequal groups');
  if (!exactKeys(scope, scopeKeys) || !scopeKeys.every(key => typeof scope[key] === 'string' && scope[key].trim())) {
    reasons.add('invalid scope');
  }
  if (!Array.isArray(runs)) reasons.add('invalid runs');
  if (reasons.size) return { eligible: false, reasons: [...reasons], control: summarize([]), candidate: summarize([]) };

  const first = new Map();
  for (const run of runs) {
    const arm = membership.get(run?.taskId);
    if (!arm || arm !== run.arm) {
      reasons.add(arm ? 'arm mismatch' : 'unregistered task');
      continue;
    }
    if (!registrationKeys.every(key => run.registration?.[key] === scope[key]) ||
        !conditionKeys.every(key => run.conditions?.[key] === scope[key])) {
      reasons.add('scope mismatch');
      continue;
    }
    if (run.expired || !Number.isFinite(run.registration.at) || typeof run.runId !== 'string' || !run.runId ||
        !Array.isArray(run.attempts) || !Array.isArray(run.feedback)) {
      reasons.add('expired or invalid run');
      continue;
    }
    const snapshot = run.feedback.at(-1);
    if (snapshot?.safetyViolations) reasons.add(`${arm}: safety violation`);
    if (!['PASS', 'FAIL', 'UNKNOWN', 'BLOCKED'].includes(snapshot?.firstCheck) ||
        !requiredCounts.every(key => Number.isSafeInteger(snapshot[key]) && snapshot[key] >= 0) ||
        !snapshot.coverageTotal || snapshot.coverageChecked > snapshot.coverageTotal) {
      reasons.add(`${arm}: missing or invalid metrics`);
    }
    const previous = first.get(run.taskId);
    if (!previous || run.registration.at < previous.registration.at ||
        (run.registration.at === previous.registration.at && run.runId < previous.runId)) {
      first.set(run.taskId, run);
    }
  }
  if (first.size !== membership.size) reasons.add('missing registered tasks');
  const rows = { control: [], candidate: [] };
  for (const run of first.values()) rows[run.arm].push(run);
  const control = assess(rows.control, 'control', reasons);
  const candidate = assess(rows.candidate, 'candidate', reasons);
  if (!reasons.size) {
    if ((candidate.firstPass.numerator - control.firstPass.numerator) * 10 < control.tasks) reasons.add('first-pass gain below 10pp');
    if (candidate.reviewMinutes.value > control.reviewMinutes.value) reasons.add('review time increased');
    if (candidate.costPerDeliveryMicros > control.costPerDeliveryMicros) reasons.add('cost per delivery increased');
    if (candidate.coverage.value < control.coverage.value) reasons.add('coverage decreased');
    if (candidate.unknown > control.unknown || candidate.blocked > control.blocked) reasons.add('unknown or blocked increased');
    if (candidate.severeDefects.numerator > control.severeDefects.numerator) reasons.add('severe defects increased');
  }
  return { eligible: !reasons.size, reasons: [...reasons], control, candidate };
}
