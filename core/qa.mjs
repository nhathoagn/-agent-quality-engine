import { execution, workspace } from '../adapters/evidence-guard.mjs';
import { approval } from './approval.mjs';
import { history, qaFiles } from './store.mjs';
import { capture, evaluate } from './verdict.mjs';

export function begin(token) {
  const files = qaFiles(token, 'open');
  const revision = workspace();
  if (!revision) throw Error('Cannot establish workspace revision');
  return files.save('begin', { revision, at: Date.now() });
}

export function collect(token, data) {
  const files = qaFiles(token, 'open');
  const start = files.get('begin');
  if (!start) throw Error('Missing qa-begin');
  const snapshot = execution(files.oracle, start);
  const result = capture(files.oracle, data, snapshot);
  files.save('capture', result);
  return evaluate(files.oracle, [result], false);
}

export function review(token, request) {
  const files = qaFiles(token, 'done');
  const run = history(token);
  const last = run.attempts.at(-1);
  if (last.attemptId !== files.attemptId) throw Error('Review only the final attempt');
  const evidence = run.attempts.map(a => ({ attempt: a.attemptId, start: files.get('begin', a.attemptId),
    result: files.get('capture', a.attemptId) }));
  const current = evidence.at(-1);
  if (!current.start || !current.result) throw Error('Missing final capture');
  const snapshot = execution(files.oracle, current.start);
  const receipts = new Set(Object.values(snapshot.checks).map(check => check.id));
  const fresh = snapshot.revision && snapshot.revision === current.result.revision &&
    current.result.cases.every(c => !c.execution || receipts.has(c.receipt));
  const captures = fresh ? evidence.map(e => e.result).filter(Boolean) : [];
  const { feedback, ...context } = run;
  const record = { run: context, evidence, revision: snapshot.revision, checks: snapshot.checks };
  const saved = files.get('approval');
  const proof = request ?? saved;
  if (!proof) throw Error('Review identities required');
  const { message, verified } = approval(record, proof);
  if (verified && fresh && !saved) {
    const { actor, reviewer, actorSignature, reviewerSignature } = proof;
    files.save('approval', { actor, reviewer, actorSignature, reviewerSignature });
  }
  const accepted = Boolean(verified && fresh);
  return { message, verified: accepted, dossier: record, selfReported: feedback?.at(-1) ?? null,
    ...evaluate(files.oracle, captures, accepted) };
}
