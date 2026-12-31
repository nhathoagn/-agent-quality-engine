import { fileScope, projectLimit } from './checkpoint.mjs';
import { id } from './events.mjs';
import { identifier } from './oracle.mjs';
import { route } from './routing.mjs';
import { coordination, pilotBook } from './store.mjs';
import { pilotContext } from './context.mjs';
import { inspect, placement } from './rollout.mjs';

function check(ok) {
  if (!ok) throw Error('Invalid coordination transition');
}

function planFor({ run, root }, options) {
  const { files, keys } = fileScope(root, options.files);
  const plan = route(run.registration, { ...options, files }, root);
  plan.maxReworks = Math.min(projectLimit(root), plan.maxReworks);
  if (run.conditions && !options.wording && plan.profile === run.registration.profile) {
    const assignment = placement(inspect(pilotBook()), run);
    if (assignment && (assignment.topic === 'qa' || plan.context.includes('profiles/golang/engineering.md')) &&
        pilotContext(plan.context, { ...assignment, arm: 'candidate' }) !== plan.context) {
      plan.pilot = assignment;
    }
  }
  return { ...plan, scope: keys };
}

function effective(plan) {
  if (!plan.pilot) return plan;
  const state = inspect(pilotBook());
  const active = ['freeze', 'pilot', 'accept'].includes(state.phase) && state.stage === plan.pilot.stage &&
    state.proposal.topic === plan.pilot.topic;
  return { ...plan, pilot: active ? plan.pilot : null, context: pilotContext(plan.context, active ? plan.pilot : null) };
}

export function preview(token, options) {
  return effective(coordination(token, session => planFor(session, options), false));
}

export function resume(token) {
  const state = coordination(token);
  return { ...state, plan: effective(state.plan) };
}

function offer(state, input, session) {
  const { role } = input;
  check(!state.active && !state.reason && state.plan.roles.includes(role));
  check(!state.results.some(row => row.round === state.round && row.role === role));
  const recipient = id(identifier(input.recipient));
  const writing = role === 'coding';
  if (writing) check(!session.writerBusy());
  else check(!state.results.some(row => row.role === 'coding' && row.recipient === recipient));
  if (writing) check(!state.results.some(row => row.role !== 'coding' && row.recipient === recipient));
  state.active = { role, recipient, handoffId: id(), access: writing ? 'write' : 'read', acknowledged: false };
}

function receive(state, input) {
  const active = state.active;
  check(active && active.handoffId === input.handoffId && active.recipient === id(identifier(input.recipient)));
  if (input.action === 'ack') {
    check(!active.acknowledged);
    active.acknowledged = true;
    return;
  }
  const { outcome, evidence } = input;
  check(active.acknowledged && ['PASS', 'FAIL', 'UNKNOWN', 'BLOCKED'].includes(outcome));
  check(typeof evidence === 'string' && /^[a-f0-9]{64}$/.test(evidence));
  if (outcome === 'FAIL') {
    const repeated = state.results.some(row => row.outcome === 'FAIL' && row.evidence === evidence);
    state.reason = repeated ? 'repeated-evidence' : state.round >= state.plan.maxReworks ? 'budget' : 'needs-rework';
  } else if (outcome !== 'PASS') state.reason = 'needs-review';
  state.results.push({ ...active, round: state.round, outcome, evidence });
  state.active = null;
}

export function coordinate(token, input) {
  const state = coordination(token, session => {
    const { run, current, advance } = session;
    const { host, hostVersion } = run.registration;
    check(input && (input.host === undefined || input.host === host) &&
      (input.hostVersion === undefined || input.hostVersion === hostVersion));
    const { action } = input;
    if (action === 'init') {
      check(!current && session.attempt.phase === 'before');
      const plan = planFor(session, input);
      return { host, hostVersion, plan, status: 'open', round: 0, active: null, reason: null,
        results: [], activeToken: advance('after') };
    }
    check(current?.status === 'open' && current.revision === input.revision);
    if (action === 'cancel') return { ...current, status: 'cancel', active: null };
    current.plan.maxReworks = Math.min(current.plan.maxReworks, projectLimit(session.root));
    switch (action) {
      case 'offer': offer(current, input, session); break;
      case 'ack':
      case 'result': receive(current, input); break;
      case 'rework':
        check(current.reason === 'needs-rework' && current.round < current.plan.maxReworks);
        current.activeToken = advance('rework');
        current.round++;
        current.reason = null;
        break;
      case 'finish':
        check(!current.active && !current.reason && current.plan.roles.every(role =>
          current.results.some(row => row.round === current.round && row.role === role && row.outcome === 'PASS')));
        current.status = 'done';
        break;
      default: throw Error('Unknown action');
    }
    return current;
  });
  return { ...state, plan: effective(state.plan) };
}
