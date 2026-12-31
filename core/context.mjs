import { checkProfile } from '../profiles/check.mjs';

const goTopics = [
  [/(?:^|[/_.-])(?:api(?=\/[^/]+$|[_.-])|http|handlers?|routes?|routers?|controllers?|endpoints?)(?=[/_.-]|$)/i, 'profiles/golang/http.md'],
  [/(?:^|[/_.-])(?:workers?|context|concurrency|timers?|goroutines?|queues?)(?=[/_.-]|$)/i, 'profiles/golang/concurrency.md'],
  [/(?:^|[/_.-])(?:db|sql|repo|repositories|repository|storage|store|transactions?)(?=[/_.-]|$)/i, 'profiles/golang/data-access.md'],
];

const interventions = new Map([
  ['qa', 'skills/qa/references/case-design.md'],
  ['go-http', 'profiles/golang/http.md'],
  ['go-data', 'profiles/golang/data-access.md'],
  ['go-concurrency', 'profiles/golang/concurrency.md'],
]);

export function pilotContext(context, assignment) {
  if (assignment?.arm !== 'candidate') return context;
  const playbook = interventions.get(assignment.topic);
  if (!playbook) throw Error('Unknown intervention');
  return context.includes(playbook) ? context : [...context, playbook];
}

export function selectContext({ profile, kind }, files, requested, wording, root) {
  const context = [];
  if (wording) return { profile: 'other', context };
  let backend;
  let ui = false;
  const goFiles = [];
  for (const file of files) {
    const { profile: selected } = checkProfile(file, root, profile);
    if (!selected) continue;
    if (selected === 'react') {
      ui = true;
      continue;
    }
    if (backend && backend !== selected) throw Error('Separate different backend frameworks into distinct scopes');
    backend = selected;
    if (backend === 'go') goFiles.push(file);
  }
  const selected = ui ? (backend ? 'fullstack' : 'react') : (backend ?? 'other');
  if (backend) context.push('skills/backend/SKILL.md');
  if (backend === 'laravel') context.push('profiles/laravel/engineering.md');
  if (backend === 'go') {
    context.push('profiles/golang/engineering.md');
    for (const [pattern, playbook] of goTopics) {
      if (goFiles.some(path => pattern.test(path))) context.push(playbook);
    }
    if (context.includes('profiles/golang/http.md')) context.push('skills/qa/references/api-contract.md');
  }
  if (requested.includes('qa')) context.push('skills/qa/SKILL.md', 'skills/qa/references/case-design.md');
  if (ui && (kind === 'browser' || requested.includes('browser'))) context.push('skills/browser/SKILL.md');
  return { profile: selected, context, backend };
}
