import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { approval } from '../core/approval.mjs';
import { adjudication, investigate } from '../core/proposal.mjs';

const scope = { repo: 'a'.repeat(32), profile: 'go', dataset: 'demo' };
const cause = 'filter.zero';
const decision = { type: 'adjudication', ...scope, taskId: '1'.repeat(32), cause, evidence: 'b'.repeat(64), outcome: 'FAIL' };
const actor = generateKeyPairSync('ed25519');
const reviewer = generateKeyPairSync('ed25519');
const trusted = {
  dev: { role: 'actor', key: actor.publicKey.export({ type: 'spki', format: 'pem' }) },
  qa: { role: 'reviewer', key: reviewer.publicKey.export({ type: 'spki', format: 'pem' }) },
};

function signed(changes = {}) {
  const record = { ...decision, ...changes };
  const proof = { actor: 'dev', reviewer: 'qa' };
  const message = Buffer.from(approval(record, proof, trusted).message);
  proof.actorSignature = sign(null, message, actor.privateKey).toString('base64');
  proof.reviewerSignature = sign(null, message, reviewer.privateKey).toString('base64');
  return { decision: record, proof };
}

test('adjudication drafts require exact fields and typed, bounded identifiers', () => {
  for (const outcome of ['FAIL', 'PASS', 'UNKNOWN', 'BLOCKED']) {
    const input = { ...decision, outcome };
    assert.deepEqual(adjudication(input), input);
  }
  for (const key of Object.keys(decision)) {
    const partial = { ...decision };
    delete partial[key];
    assert.throws(() => adjudication(partial));
  }
  for (const changes of [
    { type: 'lesson' }, { verified: true }, { cause: 'free text' }, { repo: 'A'.repeat(32) },
    { taskId: '1'.repeat(31) }, { taskId: [decision.taskId] }, { evidence: decision.taskId },
    { evidence: [decision.evidence] }, { outcome: 'fail' }, { dataset: 'unknown' }, { profile: 'invalid' },
  ]) assert.throws(() => adjudication({ ...decision, ...changes }));
});

test('retries preserve distinct evidence but only a third independent ticket opens investigation', () => {
  const one = signed();
  const retries = [one, signed({ evidence: 'a'.repeat(64) }), one];
  const two = signed({ taskId: '2'.repeat(32), evidence: 'd'.repeat(64) });
  const three = signed({ taskId: '3'.repeat(32), evidence: 'c'.repeat(64) });
  assert.deepEqual(investigate([two, ...retries], cause, scope, trusted), {
    status: 'insufficient', tickets: [decision.taskId, two.decision.taskId],
    evidence: ['a'.repeat(64), decision.evidence, two.decision.evidence],
  });
  assert.deepEqual(investigate([three, ...retries, two], cause, scope, trusted), {
    status: 'investigate', tickets: [decision.taskId, two.decision.taskId, three.decision.taskId],
    evidence: ['a'.repeat(64), decision.evidence, three.decision.evidence, two.decision.evidence],
  });
});

test('only exact-scope failures with independent, intact signatures contribute tickets or evidence', () => {
  const other = { taskId: '2'.repeat(32), evidence: 'c'.repeat(64) };
  const { decision: record, proof } = signed(other);
  const excluded = [
    null, {}, { decision: record }, { decision: record, proof: {} }, { decision: record, proof: { verified: true } },
    { decision: record, proof: { ...proof, reviewerSignature: proof.actorSignature } },
    { decision: { ...record, taskId: '3'.repeat(32) }, proof },
    { decision: { ...record, evidence: 'd'.repeat(64) }, proof },
    ...[{ cause: 'filter.Zero' }, { repo: 'c'.repeat(32) }, { profile: 'react' }, { dataset: 'live' },
      { outcome: 'PASS' }, { outcome: 'UNKNOWN' }, { outcome: 'BLOCKED' }, { verified: true },
      { type: 'lesson' }, { evidence: 'malformed' }].map(change => signed({ ...other, ...change })),
  ];
  assert.deepEqual(investigate([...excluded, signed()], cause, scope, trusted), {
    status: 'insufficient', tickets: [decision.taskId], evidence: [decision.evidence],
  });
  assert.deepEqual(investigate([signed()], cause, scope, null), { status: 'insufficient', tickets: [], evidence: [] });
});
