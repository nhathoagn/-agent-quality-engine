import { registration } from './feedback.mjs';
import { digest, identifier } from './oracle.mjs';

const labels = new Map([
  ['input', 'input'], ['đầu vào', 'input'], ['dữ liệu vào', 'input'], ['example', 'input'], ['ví dụ', 'input'],
  ['given', 'steps'], ['when', 'input'], ['then', 'expected'], ['khi', 'input'], ['thì', 'expected'],
  ['example subject', 'input'], ['steps', 'steps'], ['steps to reproduce', 'steps'], ['bước thực hiện', 'steps'],
  ['các bước tái hiện', 'steps'], ['expected', 'expected'], ['expected result', 'expected'],
  ['expected behavior', 'expected'], ['mong đợi', 'expected'], ['kết quả mong đợi', 'expected'],
  ['acceptance criteria', 'criteria'], ['tiêu chí nghiệm thu', 'criteria'], ['ac', 'criteria'],
  ['actual', 'ignore'], ['actual result', 'ignore'], ['actual behavior', 'ignore'], ['thực tế', 'ignore'],
  ['kết quả thực tế', 'ignore'], ['notes', 'ignore'], ['ghi chú', 'ignore'], ['cause', 'ignore'],
]);

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim().length > 0;

function fields(value, allowed) {
  if (!object(value) || Object.keys(value).some(key => !allowed.includes(key))) throw Error('Invalid draft fields');
}

function extract(description) {
  const cases = [];
  let current = {};
  let section = '';
  let fence = false;
  function next() {
    if (Object.keys(current).length) cases.push(current);
    current = {};
    section = '';
  }
  for (const [index, raw] of description.split(/\r?\n/).entries()) {
    let line = raw.trim();
    if (/^(```|~~~)/.test(line)) {
      fence = !fence;
      continue;
    }
    if (!line) {
      if (section !== 'criteria' && section !== 'steps' && text(current[section]) && !fence) section = '';
      continue;
    }
    if (!fence) {
      line = line.replace(/^#{1,6}\s+/, '').replace(/^\*\*([^*]+)\*\*/, '$1').trim();
      const step = line.match(/^(Given|When|Then|Khi|Thì)\s+(.+)$/u);
      const heading = step && (step[1] === 'Given' || current.title || current.steps || current.input)
        ? step : line.match(/^([^:：]{1,48})(?:[:：]\s*(.*))?$/);
      const label = heading?.[1].trim().toLowerCase();
      const kind = labels.get(label);
      if (/^(scenario|case|trường hợp|kịch bản)\s*(?:\d+)?[:：]/iu.test(line)) {
        next();
        current.title = line;
        current.line = index + 1;
        continue;
      }
      if (kind) {
        if (kind === 'ignore') { section = 'ignore'; continue; }
        if (section === 'ignore' && heading === step) continue;
        if (kind === 'criteria' || Object.hasOwn(current, kind) || (kind !== 'expected' && Object.hasOwn(current, 'expected'))) next();
        section = kind;
        if (kind !== 'criteria') current[kind] = '';
        line = heading[2] ?? '';
      } else if (/^#{1,6}\s/.test(raw.trim()) || /^[\p{L} ]{1,48}[:：]$/u.test(line)) {
        section = '';
      }
      if (section === 'criteria' || /^AC\d+\s*[:：]/i.test(line)) {
        const criterion = line.replace(/^(?:AC\d+\s*[:：]|[-*+] |\d+[.)] )\s*/i, '').replace(/^\[[ xX]\]\s*/, '');
        if (!criterion) continue;
        next();
        section = 'criteria';
        const pair = criterion.match(/^(.+?)\s+(?:=>|->|→)\s+(.+)$/);
        current = pair ? { input: pair[1], expected: pair[2] } : { expected: criterion };
        current.line = index + 1;
        continue;
      }
    }
    if (!section || section === 'criteria' || section === 'ignore') continue;
    current.line ??= index + 1;
    if (line) current[section] = current[section] ? `${current[section]}\n${line}` : line;
  }
  next();
  return cases.length ? cases : [{ line: 1 }];
}

function proposed(raw, expected) {
  if (!text(raw)) return undefined;
  const value = raw.replace(/^`([^`]+)`$/, '$1');
  try {
    const parsed = JSON.parse(value);
    if (object(parsed)) return parsed;
    return expected ? { value: parsed } : parsed;
  } catch {
    if (value.startsWith('{') || value.startsWith('[')) return undefined;
    return { text: value };
  }
}

export function ticketDraft(request) {
  fields(request, ['ticket', 'description', 'source', 'version', 'environment', 'check', 'command', 'group',
    'conflict', 'answers', 'artifact']);
  const { ticket, description, source, version, environment, check, command, group, conflict, answers = {}, artifact } = request;
  identifier(ticket);
  if (!text(description) || description.length > 65536 || !object(answers) ||
      (conflict !== undefined && typeof conflict !== 'boolean')) throw Error('Invalid ticket');
  const gaps = [];
  if (!text(source)) gaps.push('MISSING_SOURCE');
  if (!Number.isSafeInteger(version) || version < 1) gaps.push('MISSING_VERSION');
  if (conflict) gaps.push('SOURCE_CONFLICT');
  if (!group) gaps.push('MISSING_GROUP');
  else registration(group);
  if (!text(environment)) gaps.push('MISSING_ENVIRONMENT');
  else identifier(environment);
  if (!text(check)) gaps.push('MISSING_CHECK');
  else identifier(check);
  if (!text(command)) gaps.push('MISSING_COMMAND');
  const candidates = extract(description);
  if (candidates.length > 100) throw Error('Too many cases');
  const cases = candidates.map((candidate, index) => {
    const id = `F${String(index + 1).padStart(2, '0')}`;
    const answer = answers[id] ?? {};
    fields(answer, ['input', 'expected']);
    const data = proposed(candidate.input, false);
    const steps = proposed(candidate.steps, false);
    const suggestion = data !== undefined && steps !== undefined ? { steps, data } : Object.hasOwn(candidate, 'input') ? data : steps;
    const input = Object.hasOwn(answer, 'input') ? answer.input : suggestion;
    const expected = Object.hasOwn(answer, 'expected') ? answer.expected : proposed(candidate.expected, true);
    if (input === undefined) gaps.push(`${id}:MISSING_INPUT`);
    if (!object(expected) || !Object.keys(expected).length) gaps.push(`${id}:MISSING_EXPECTED`);
    else Object.keys(expected).forEach(identifier);
    return { id, evidence: candidate, input, expected, supplied: Object.keys(answer).sort() };
  });
  fields(answers, cases.map(c => c.id));
  const draft = { ticket, source, version, environment, group, check, command, artifact, cases, gaps };
  const status = gaps.length ? 'NEEDS_INPUT' : 'AWAITING_CONFIRMATION';
  const reviewHash = gaps.length ? undefined : digest({ request, cases });
  return { ...draft, status, reviewHash };
}

export function confirmDraft(request, ticket, reviewHash) {
  const draft = ticketDraft(request);
  if (draft.ticket !== ticket || !draft.reviewHash || draft.reviewHash !== reviewHash) throw Error('Unconfirmed draft');
  const { source, version, environment, artifact, check, command, group } = draft;
  const reference = `${source}:${digest(request.description)}`;
  const requirements = draft.cases.map(({ id, input, expected }, index) => ({
    id: `R${index + 1}`, source: reference, cases: [{ id, input, expected, check, command }],
  }));
  return { ...group, oracle: { version, environment, requirements, artifact } };
}
