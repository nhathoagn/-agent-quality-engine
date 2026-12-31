import { approval } from './approval.mjs';
import { id } from './events.mjs';
import { adjudication, investigate } from './proposal.mjs';
import { review } from './qa.mjs';
import { assessment, inspect, transition } from './rollout.mjs';
import { pilotBook } from './store.mjs';

export function pilot(input) {
  if (input.action === 'adjudicate') {
    const result = review(input.token);
    const { repo, taskId, registration } = result.dossier.run;
    if (!result.verified || result.verdict !== 'FAIL' || registration.dataset !== 'demo') throw Error('Expected reviewed failure');
    const decision = adjudication({ type: 'adjudication', repo, taskId, cause: input.cause,
      evidence: result.message.split(':').at(-1), outcome: result.verdict,
      profile: registration.profile, dataset: registration.dataset });
    return { decision, ...approval(decision, input.proof) };
  }
  const book = pilotBook();
  switch (input.action) {
    case 'ids': {
      if (!Array.isArray(input.tickets) || !input.tickets.length || input.tickets.length > 1000 ||
          input.tickets.some(t => typeof t !== 'string' || !t.trim()) || typeof input.model !== 'string' || !input.model.trim()) {
        throw Error('Expected ticket list and model');
      }
      return { repo: book.repo, modelId: id('model', input.model), tickets: input.tickets.map(t => id(book.repo, t)) };
    }
    case 'investigate':
      return investigate(input.records, input.cause, { repo: book.repo, profile: input.profile, dataset: 'demo' });
    case 'status': {
      const state = inspect(book);
      return { ...state, decisions: book.entries.length };
    }
    case 'compare':
      return assessment(book, inspect(book));
    default: {
      const { entry, ...result } = transition(book, input);
      if (entry) book.append(entry);
      return { ...result, applied: Boolean(entry) };
    }
  }
}
