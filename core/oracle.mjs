import { createHash } from 'node:crypto';

function canonical(value, depth = 0) {
  if (depth > 32 || value === undefined || (typeof value === 'number' && !Number.isFinite(value))) {
    throw Error('Invalid case value');
  }
  if (Array.isArray(value)) return value.map(item => canonical(item, depth + 1));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key], depth + 1)]));
}

export function digest(value) {
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}

export function identifier(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(value)) throw Error('Invalid identifier');
  return value;
}

export function unique(items) {
  if (!Array.isArray(items) || items.length > 1000) throw Error('Invalid case list');
  const index = new Map();
  for (const item of items) {
    if (index.has(identifier(item.id))) throw Error('Duplicate ID');
    index.set(item.id, item);
  }
  return index;
}

export function lockOracle(spec) {
  if (!Number.isSafeInteger(spec.version) || spec.version < 1) throw Error('Invalid oracle version');
  const environment = identifier(spec.environment);
  unique(spec.requirements);
  if (!spec.requirements.length) throw Error('Missing requirements');
  unique(spec.requirements.flatMap(r => r.cases));
  const requirements = spec.requirements.map(r => {
    if (r.conflict !== undefined && typeof r.conflict !== 'boolean') throw Error('Invalid conflict');
    const source = typeof r.source === 'string' && r.source.trim() ? digest(r.source) : null;
    const cases = r.cases.map(c => {
      if (typeof c.command !== 'string' || !c.command.trim() || !c.expected || typeof c.expected !== 'object' ||
          Array.isArray(c.expected) || !Object.keys(c.expected).length) throw Error('Invalid case');
      const expected = Object.entries(c.expected).map(([name, value]) => ({ name: identifier(name), hash: digest(value) }));
      return { id: c.id, input: digest(c.input), expected, check: identifier(c.check), command: digest(c.command) };
    });
    return { id: r.id, source, blocked: !source || r.conflict === true, cases };
  });
  const oracle = { version: spec.version, environment, requirements };
  if (spec.artifact !== undefined) {
    const { kind, sha256, commit } = spec.artifact ?? {};
    if (!['docker', 'release'].includes(kind) || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256) ||
        typeof commit !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) throw Error('Invalid artifact pin');
    oracle.artifact = { kind, sha256, commit };
  }
  return oracle;
}
