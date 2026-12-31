import { id } from './events.mjs';

const dimensions = {
  dataset: ['demo', 'live'], host: ['agy', 'claude', 'omp'], mode: ['native', 'cli', 'manual'],
  kind: ['fix', 'feature', 'refactor', 'review', 'browser'], difficulty: ['low', 'medium', 'high'],
  profile: ['go', 'react', 'laravel', 'fullstack', 'other'],
};
const verdicts = ['PASS', 'FAIL', 'BLOCKED', 'UNKNOWN'];
const counts = ['reviewMinutes', 'interventions', 'tokens', 'contextTokens', 'costMicros', 'durationSeconds',
  'coverageTotal', 'coverageChecked', 'confirmed', 'rejected', 'pending', 'escapedDefects',
  'severeDefects', 'repeatedCases', 'flakyCases', 'safetyViolations'];
const dates = ['closedAt', 'observedThrough', 'reopenedAt'];

function requireValid(ok) {
  if (!ok) throw Error('Invalid baseline input');
}

function fields(input, allowed) {
  requireValid(input && typeof input === 'object' && !Array.isArray(input));
  requireValid(Object.keys(input).every(key => allowed.includes(key)));
}

export function registration(input) {
  fields(input, [...Object.keys(dimensions), 'hostVersion', 'model']);
  const result = { at: Date.now() };
  for (const [key, choices] of Object.entries(dimensions)) {
    requireValid(choices.includes(input[key]));
    result[key] = input[key];
  }
  requireValid(typeof input.hostVersion === 'string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(input.hostVersion));
  result.hostVersion = input.hostVersion;
  if (input.model !== undefined) {
    requireValid(typeof input.model === 'string' && input.model.trim() && input.model.length <= 128);
    result.modelId = id('model', input.model);
  }
  return result;
}

export function parseFeedback(input, now = Date.now()) {
  fields(input, ['revision', 'firstCheck', 'delivery', 'reopenReason', ...counts, ...dates]);
  requireValid(Number.isSafeInteger(input.revision) && input.revision > 0 && verdicts.includes(input.firstCheck));
  const result = { revision: input.revision, firstCheck: input.firstCheck };
  if (input.delivery !== undefined) {
    requireValid(verdicts.includes(input.delivery));
    result.delivery = input.delivery;
  }
  for (const key of counts) {
    if (input[key] === undefined) continue;
    requireValid(Number.isSafeInteger(input[key]) && input[key] >= 0 && input[key] <= 1e10);
    result[key] = input[key];
  }
  for (const [part, total] of [['coverageChecked', 'coverageTotal'], ['flakyCases', 'repeatedCases'], ['severeDefects', 'escapedDefects']]) {
    if (part in result || total in result) requireValid(result[part] <= result[total]);
  }
  requireValid(('confirmed' in result) === ('rejected' in result));
  for (const key of dates) {
    if (input[key] === undefined) continue;
    const value = input[key];
    requireValid(typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value));
    const date = Date.parse(value);
    requireValid(date <= now && new Date(date).toISOString().slice(0, 10) === value);
    result[key] = date;
  }
  if ('observedThrough' in result) requireValid(result.observedThrough >= result.closedAt);
  if ('reopenedAt' in result || 'reopenReason' in input) {
    requireValid(result.reopenedAt >= result.closedAt && result.reopenedAt <= result.observedThrough);
    requireValid(['same', 'other', 'unknown'].includes(input.reopenReason));
    result.reopenReason = input.reopenReason;
  }
  return result;
}
