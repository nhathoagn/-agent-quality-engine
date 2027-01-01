import { inspectArtifact } from '../../adapters/artifact.mjs';
import { workspace } from '../../adapters/evidence-guard.mjs';
import { digest, unique } from '../../core/oracle.mjs';
import { history, qaFiles } from '../../core/store.mjs';
import { collectionPlan, runtimeCommit } from './collection.mjs';
import { withBrowser } from './policy.mjs';

function matchesPlan(oracle, plan) {
  const cases = unique(collectionPlan(plan));
  for (const requirement of oracle.requirements) {
    if (requirement.blocked || !requirement.cases.length) return false;
    for (const item of requirement.cases) {
      const planned = cases.get(item.id);
      if (!planned || digest(planned.input) !== item.input || item.expected.length !== Object.keys(planned.expected).length ||
          item.expected.some(({ name, hash }) => !Object.hasOwn(planned.expected, name) || digest(planned.expected[name]) !== hash)) return false;
      cases.delete(item.id);
    }
  }
  return cases.size === 0;
}

export async function preflight(token, plan) {
  const blocked = status => ({ ready: false, status });
  const files = qaFiles(token, 'open');
  const { oracle } = files;
  const run = history(token);
  const start = files.get('begin');
  if (!start || files.get('capture') || files.attemptId !== run.attempts.at(-1).attemptId) return blocked('INVALID_ATTEMPT');
  if (oracle.environment !== 'local' || run.registration.kind !== 'browser' || run.registration.dataset !== plan.scope?.dataset) {
    return blocked('ENVIRONMENT_MISMATCH');
  }
  if (!matchesPlan(oracle, plan)) return blocked('PLAN_MISMATCH');
  if (!oracle.artifact) return blocked('MISSING_PIN');
  if (start.artifact?.status !== 'MATCH') return blocked(start.artifact?.status ?? 'UNAVAILABLE');
  if (workspace() !== start.revision) return blocked('WORKSPACE_CHANGED');
  const artifact = inspectArtifact(oracle.artifact);
  if (artifact.status !== 'MATCH') return blocked(artifact.status);
  if (artifact.identity !== start.artifact.identity) return blocked('ARTIFACT_CHANGED');
  const { locale, timezoneId, viewport } = plan.scope;
  let status = 'BROWSER_UNAVAILABLE';
  try {
    const commit = await withBrowser({ urls: plan.urls, locale, timezoneId, viewport }, (_, readJson) => {
      status = 'RUNTIME_UNAVAILABLE';
      return runtimeCommit(plan, readJson);
    });
    if (commit !== oracle.artifact.commit) return blocked('RUNTIME_MISMATCH');
    return { ready: true, status: 'READY', commit };
  } catch {
    return blocked(status);
  }
}
