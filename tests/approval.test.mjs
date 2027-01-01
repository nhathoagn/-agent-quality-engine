import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { approval } from '../core/approval.mjs';

const pair = () => generateKeyPairSync('ed25519');
const dev = pair(), qa = pair();
const pem = key => key.publicKey.export({ type: 'spki', format: 'pem' });
const trusted = { alice: { role: 'actor', key: pem(dev) }, bob: { role: 'reviewer', key: pem(qa) } };
const record = { run: 'r', attempt: 'a', host: 'agy', session: 'one', oracle: 'v1', revision: 'abc', evidence: 'data' };
const request = { actor: 'alice', reviewer: 'bob' };
function signed(input, actor, reviewer) {
  const message = Buffer.from(approval(record, input, trusted).message);
  return { ...input, actorSignature: sign(null, message, actor.privateKey).toString('base64'),
    reviewerSignature: sign(null, message, reviewer.privateKey).toString('base64') };
}

test('a disabled reviewer or a second key for the same person cannot approve', () => {
  const proof = signed(request, dev, qa);
  const enrolled = {
    alice: { ...trusted.alice, personId: 'one' },
    bob: { ...trusted.bob, personId: 'two' },
  };
  assert.equal(approval(record, proof, enrolled).verified, true);
  for (const change of [{ disabled: true }, { personId: 'one' }, { key: pem(dev) }, { role: 'actor' }]) {
    assert.equal(approval(record, proof, { ...enrolled, bob: { ...enrolled.bob, ...change } }).verified, false);
  }
  for (const personId of [undefined, null, '', ' ', NaN, -1, 0]) {
    assert.equal(approval(record, proof, { ...enrolled, bob: { ...trusted.bob, personId } }).verified, false);
  }
});

test('offline approval requires two enrolled identities, distinct keys and a matching review dossier', () => {
  const proof = signed(request, dev, qa);
  assert.equal(approval(record, proof, trusted).verified, true);
  for (const key of Object.keys(record)) {
    assert.equal(approval({ ...record, [key]: 'changed' }, proof, trusted).verified, false);
  }
  assert.equal(approval(record, proof, null).verified, false);
  assert.equal(approval(record, { ...proof, role: 'reviewer' }, trusted).verified, false);
  assert.equal(approval(record, { ...proof, verified: true }, trusted).verified, false);
  assert.equal(approval(record, signed(request, dev, dev), trusted).verified, false);
  const alias = { ...trusted, bob: { role: 'reviewer', key: pem(dev) } };
  assert.equal(approval(record, signed(request, dev, dev), alias).verified, false);
  assert.equal(approval(record, { ...proof, reviewer: 'alice' }, trusted).verified, false);
  assert.equal(approval(record, signed({ actor: 'bob', reviewer: 'alice' }, qa, dev), trusted).verified, false);
  assert.equal(approval(record, { ...proof, reviewerSignature: 'invalid' }, trusted).verified, false);
});
