import { execution, workspace } from '../adapters/evidence-guard.mjs';
import { inspectArtifact } from '../adapters/artifact.mjs';
import { approval } from './approval.mjs';
import { digest } from './oracle.mjs';
import { history, qaFiles } from './store.mjs';
import { capture, evaluate } from './verdict.mjs';

export function begin(token) {
  const files = qaFiles(token, 'open');
  const revision = workspace();
  if (!revision) throw Error('Cannot establish workspace revision');
  const artifact = inspectArtifact(files.oracle.artifact);
  return files.save('begin', { revision, artifact, at: Date.now() });
}

export function collect(token, data) {
  const files = qaFiles(token, 'open');
  const start = files.get('begin');
  if (!start) throw Error('Missing qa-begin');
  const snapshot = execution(files.oracle, start);
  if (files.oracle.artifact) {
    const end = inspectArtifact(files.oracle.artifact);
    snapshot.artifact = end.status !== 'MATCH' ? end.status
      : start.artifact?.status !== 'MATCH' || start.artifact.identity !== end.identity ? 'CHANGED' : 'MATCH';
  }
  const result = capture(files.oracle, data, snapshot);
  files.save('capture', result);
  return evaluate(files.oracle, [result], false);
}

function assessment(record) {
  const { evidence, revision, checks, run } = record;
  const current = evidence.at(-1);
  const receipts = new Set(Object.values(checks).filter(check => check.valid).map(check => check.id));
  const fresh = Boolean(revision && revision === current.result.revision &&
    current.result.cases.every(c => !c.execution || receipts.has(c.receipt)));
  const captures = fresh ? evidence.map(e => e.result).filter(Boolean) : [];
  const summary = evaluate(run.oracle, captures, false);
  const eligible = fresh && ['PASS', 'FAIL'].includes(summary.observed);
  return { fresh, eligible, summary, captures };
}

export function signingMessage(draft, actor, reviewer) {
  const record = draft.dossier;
  const proof = approval(record, { actor, reviewer });
  if (proof.status !== 'PENDING_SIGNATURES' || proof.message !== draft.message || record.run.status !== 'done') {
    throw Error('Invalid review draft');
  }
  const { eligible, summary } = assessment(record);
  if (!eligible || Object.entries(summary).some(([key, value]) => value !== undefined && digest(value) !== digest(draft[key]))) {
    throw Error('Review summary mismatch');
  }
  return proof.message;
}

export function review(token, request, { allowUnsigned = false } = {}) {
  const files = qaFiles(token, 'done');
  const run = history(token);
  const last = run.attempts.at(-1);
  if (last.attemptId !== files.attemptId) throw Error('Review only the final attempt');
  const evidence = run.attempts.map(a => ({ attempt: a.attemptId, start: files.get('begin', a.attemptId),
    result: files.get('capture', a.attemptId) }));
  const current = evidence.at(-1);
  if (!current.start || !current.result) throw Error('Missing final capture');
  const snapshot = execution(files.oracle, current.start);
  const { feedback, ...context } = run;
  const record = { run: context, evidence, revision: snapshot.revision, checks: snapshot.checks };
  const saved = files.get('approval');
  if (request && saved) throw Error('Use qa-status to check an existing approval');
  const proof = request ?? saved;
  if (!proof && !allowUnsigned) throw Error('Review identities required');
  const { fresh, eligible, summary, captures } = assessment(record);
  const signature = proof ? approval(record, proof) : { verified: false, status: 'UNSIGNED' };
  const accepted = signature.verified && eligible;
  if (accepted && !saved) {
    const { actor, reviewer, actorSignature, reviewerSignature } = proof;
    files.save('approval', { actor, reviewer, actorSignature, reviewerSignature });
  }
  const approvalStatus = !fresh ? 'STALE_EVIDENCE' : !eligible ? 'INSUFFICIENT_EVIDENCE' : signature.status;
  return { message: signature.message, verified: accepted, approvalStatus, dossier: record,
    selfReported: feedback?.at(-1) ?? null, ...(accepted ? evaluate(files.oracle, captures, true) : summary) };
}
