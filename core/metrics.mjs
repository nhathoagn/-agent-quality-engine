const windowMs = 14 * 86400000;

function ratio(numerator, denominator) {
  return { numerator, denominator, value: denominator ? numerator / denominator : null };
}

export function summarize(runs) {
  const tasks = runs.length;
  const outcomes = { PASS: 0, FAIL: 0, BLOCKED: 0, UNKNOWN: 0 };
  let rework = 0, retry = 0, cancelled = 0, open = 0, missing = 0;
  let mature = 0, reopened = 0, unresolvedReopen = 0, closed = 0, delivered = 0;
  const totals = new Map();
  const paired = { coverage: [0, 0], falsePositive: [0, 0], flaky: [0, 0] };
  for (const run of runs) {
    for (const attempt of run.attempts) {
      if (attempt.phase === 'rework') rework++;
      if (attempt.phase === 'retry') retry++;
    }
    const f = run.feedback.at(-1);
    const done = run.status === 'done';
    if (run.status === 'cancel') cancelled++;
    else if (!done) open++;
    if (!f) missing++;
    outcomes[done && f ? f.firstCheck : 'UNKNOWN']++;
    if (!f) continue;
    if (done && f.delivery === 'PASS') delivered++;
    for (const key of ['reviewMinutes', 'interventions', 'tokens', 'contextTokens', 'costMicros', 'durationSeconds',
      'escapedDefects', 'severeDefects', 'pending', 'safetyViolations']) {
      if (f[key] === undefined) continue;
      const total = totals.get(key) ?? [0, 0];
      total[0] += f[key];
      total[1]++;
      totals.set(key, total);
    }
    if (f.coverageTotal !== undefined) {
      paired.coverage[0] += f.coverageChecked;
      paired.coverage[1] += f.coverageTotal;
    }
    if (f.repeatedCases !== undefined) {
      paired.flaky[0] += f.flakyCases;
      paired.flaky[1] += f.repeatedCases;
    }
    if (f.rejected !== undefined && f.confirmed !== undefined) {
      paired.falsePositive[0] += f.rejected;
      paired.falsePositive[1] += f.confirmed + f.rejected;
    }
    if (!done || f.closedAt === undefined) continue;
    closed++;
    const deadline = f.closedAt + windowMs;
    if (!(f.observedThrough >= deadline)) continue;
    if (f.reopenedAt <= deadline && f.reopenReason === 'unknown') {
      unresolvedReopen++;
      continue;
    }
    mature++;
    if (f.reopenedAt <= deadline && f.reopenReason === 'same') reopened++;
  }
  const average = key => ratio(...(totals.get(key) ?? [0, 0]));
  const cost = average('costMicros');
  const completeCost = cost.denominator === tasks && runs.every(r =>
    r.status === 'cancel' || ['PASS', 'FAIL'].includes(r.feedback.at(-1)?.delivery));
  return {
    tasks, cancelled, open, missingFeedback: missing, delivered,
    failed: outcomes.FAIL, blocked: outcomes.BLOCKED, unknown: outcomes.UNKNOWN,
    firstPass: ratio(outcomes.PASS, tasks), decidedFirstPass: ratio(outcomes.PASS, outcomes.PASS + outcomes.FAIL),
    unresolved: ratio(outcomes.UNKNOWN + outcomes.BLOCKED, tasks),
    retry: ratio(retry, tasks), rework: ratio(rework, tasks),
    reviewMinutes: average('reviewMinutes'), interventions: average('interventions'),
    durationSeconds: average('durationSeconds'), tokens: average('tokens'), contextTokens: average('contextTokens'), costMicros: cost,
    costPerDeliveryMicros: completeCost && delivered ? cost.numerator / delivered : null,
    coverage: ratio(...paired.coverage), falsePositive: ratio(...paired.falsePositive), flaky: ratio(...paired.flaky),
    pending: average('pending'), escapedDefects: average('escapedDefects'), severeDefects: average('severeDefects'),
    safetyViolations: average('safetyViolations'), reopened: ratio(reopened, mature),
    unresolvedReopen, incompleteFollowup: closed - mature - unresolvedReopen,
  };
}
