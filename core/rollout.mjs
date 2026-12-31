import { readFileSync } from 'node:fs';
import { approval } from './approval.mjs';
import { compare, validateGroups, registrationKeys as dimensions, conditionKeys as conditions } from './comparison.mjs';
import { pilotContext } from './context.mjs';
import { digest, identifier } from './oracle.mjs';
import { investigate } from './proposal.mjs';

const inactive = ['off', 'expired', 'reject', 'rollback'];

function requirePilot(ok) {
  if (!ok) throw Error('Invalid pilot transition');
}

export function pilotConditions(input) {
  requirePilot(input && Object.keys(input).length === conditions.length);
  return Object.fromEntries(conditions.map(key => [key, identifier(input[key])]));
}

function tickets(groups) {
  return [...groups.control, ...groups.candidate];
}

function enrollment(book, groups, excluded) {
  validateGroups(groups, excluded);
  requirePilot(Object.keys(groups).length === 2 && groups.control.length === groups.candidate.length &&
    groups.control.length >= 30 && groups.control.length <= 500);
  const ids = new Set(tickets(groups));
  requirePilot(!book.runs.some(run => ids.has(run.taskId)));
  return groups;
}

function fingerprint(playbook) {
  return digest(readFileSync(new URL('../' + playbook, import.meta.url), 'utf8'));
}

function freeze(book, input, trusted, now) {
  const { scope, cause, topic, exceptions, expiresAt } = input;
  requirePilot(scope.dataset === 'demo' && Object.keys(scope).length === dimensions.length + conditions.length);
  for (const key of [...dimensions, ...conditions]) identifier(scope[key]);
  requirePilot(/^[a-f0-9]{32}$/.test(scope.modelId) && Array.isArray(exceptions) &&
    exceptions.every(value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value)));
  requirePilot(Number.isSafeInteger(expiresAt) && expiresAt > now);
  const finding = investigate(input.records, identifier(cause), { ...scope, repo: book.repo }, trusted);
  requirePilot(finding.status === 'investigate');
  const groups = enrollment(book, input.groups, [...finding.tickets, ...exceptions]);
  const [playbook] = pilotContext([], { topic: identifier(topic), arm: 'candidate' });
  requirePilot(topic === 'qa' || ['go', 'fullstack'].includes(scope.profile));
  return { version: identifier(input.version), scope, topic, playbook, content: fingerprint(playbook), exceptions, cause, finding,
    groups, expiresAt, rollback: 'original-context' };
}

export function inspect(book, trusted, now = Date.now()) {
  let state = { phase: 'off', head: null };
  for (const { record, proof } of book.entries) {
    if (record?.repo !== book.repo || record.parent !== state.head || record.type !== 'pilot-v1' ||
        !approval(record, proof, trusted).verified) return { phase: 'invalid', head: null };
    if (record.action === 'freeze') {
      state = { proposal: record, reviewer: proof.reviewer, groups: record.groups };
    } else if (proof.reviewer !== state.reviewer) return { phase: 'invalid', head: null };
    if (record.action !== 'continue') {
      state.phase = record.action;
      state.since = record.at;
      state.stage = digest(record);
      if (record.action === 'pilot') state.groups = record.groups;
    }
    state.head = digest(record);
  }
  if (!inactive.includes(state.phase) && now >= state.proposal.expiresAt) state.phase = 'expired';
  if (!inactive.includes(state.phase)) {
    const [file] = pilotContext([], { arm: 'candidate', topic: state.proposal.topic });
    if (file !== state.proposal.playbook || fingerprint(file) !== state.proposal.content ||
        book.runs.some(run => run.pilot?.stage === state.stage &&
          run.feedback.some(snapshot => snapshot.safetyViolations > 0))) state.phase = 'halted';
  }
  return state;
}

export function placement(state, run) {
  if (!['freeze', 'pilot', 'accept'].includes(state.phase)) return null;
  const { scope, exceptions, finding, topic } = state.proposal;
  if (!(run.registration?.at >= state.since) || exceptions.includes(run.taskId) || finding.tickets.includes(run.taskId) ||
      !dimensions.every(k => run.registration[k] === scope[k]) || !conditions.every(k => run.conditions?.[k] === scope[k])) return null;
  let arm = ['control', 'candidate'].find(key => state.groups[key].includes(run.taskId));
  if (state.phase === 'accept') {
    if (arm || tickets(state.proposal.groups).includes(run.taskId)) return null;
    arm = 'candidate';
  }
  return arm ? { stage: state.stage, arm, topic } : null;
}

export function assessment(book, state) {
  requirePilot(['freeze', 'pilot'].includes(state.phase));
  const members = new Set(tickets(state.groups));
  const runs = book.runs.filter(run => members.has(run.taskId));
  const rows = runs.map(run => ({ ...run, arm: run.pilot?.stage === state.stage ? run.pilot.arm : null }));
  const report = compare(state.groups, rows, state.proposal.scope);
  if (new Set(rows.map(run => run.registration?.team)).size > 1) {
    report.reasons.push('team mismatch');
    report.eligible = false;
  }
  const evidence = digest(rows.map(row => digest(row)).sort());
  return { ...report, evidence };
}

export function transition(book, input, trusted, now = Date.now()) {
  const state = inspect(book, trusted, now);
  const { action, proof, at = now } = input;
  requirePilot(proof && Number.isSafeInteger(at) && at <= now && now - at < 3600000);
  const record = { type: 'pilot-v1', repo: book.repo, parent: state.head, action, at };
  if (action === 'freeze') {
    requirePilot(inactive.includes(state.phase));
    Object.assign(record, freeze(book, input, trusted, now));
  } else {
    requirePilot((['freeze', 'pilot', 'accept'].includes(state.phase) ||
      (state.phase === 'halted' && ['rollback', 'reject'].includes(action))) &&
      proof.reviewer === state.reviewer && at >= state.since);
    if (action === 'pilot' || action === 'accept') {
      requirePilot(state.phase === (action === 'pilot' ? 'freeze' : 'pilot'));
      record.report = assessment(book, state);
      requirePilot(record.report.eligible);
      if (action === 'pilot') {
        const { finding, exceptions } = state.proposal;
        record.groups = enrollment(book, input.groups, [...finding.tickets, ...exceptions, ...tickets(state.groups)]);
      }
    } else {
      requirePilot(['continue', 'reject', 'rollback'].includes(action));
      if (action === 'continue') requirePilot(state.phase !== 'accept');
    }
  }
  const { verified, message } = approval(record, proof, trusted);
  const { actor, reviewer, actorSignature, reviewerSignature } = proof;
  const result = { record, message, verified };
  if (verified) result.entry = { record, proof: { actor, reviewer, actorSignature, reviewerSignature } };
  return result;
}
