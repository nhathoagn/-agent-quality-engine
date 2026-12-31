import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { id } from './events.mjs';

export function latest(records) {
  if (!existsSync(join(records, 'coord-1.json'))) return null;
  let revision = 1;
  for (const name of readdirSync(records)) {
    const match = /^coord-([1-9]\d*)\.json$/.exec(name);
    if (match) revision = Math.max(revision, Number(match[1]));
  }
  const state = JSON.parse(readFileSync(join(records, 'coord-' + revision + '.json'), 'utf8'));
  if (state.version !== 1 || state.revision !== revision) throw Error('Invalid checkpoint');
  return state;
}

export function exclusive(dir, update) {
  const lock = join(dirname(dir), 'coord.lock');
  mkdirSync(lock, { mode: 0o700 });
  try {
    return update();
  } finally {
    rmdirSync(lock);
  }
}

export function projectLimit(root) {
  const file = join(root, '.aqe.json');
  if (!existsSync(file)) return 2;
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 4096) throw Error('Invalid project settings');
  const { enabled, maxReworks = 2 } = JSON.parse(readFileSync(file, 'utf8'));
  if (enabled !== true || ![0, 1, 2].includes(maxReworks)) throw Error('Coordination disabled');
  return maxReworks;
}

export function fileScope(root, paths) {
  if (!Array.isArray(paths) || !paths.length || paths.length > 256) throw Error('Expected file scope');
  const files = paths.map(path => {
    if (typeof path !== 'string' || path.length > 1024 || /[:*?<>|\x00-\x1f]/.test(path)) throw Error('Invalid path');
    const parts = path.replaceAll('\\', '/').split('/');
    let target = root;
    for (const part of parts) {
      if (!part || /[. ]$/.test(part) || part.toLowerCase() === '.git') throw Error('Invalid scope');
      target = resolve(target, part);
      const info = lstatSync(target, { throwIfNoEntry: false });
      if (info && (info.isSymbolicLink() || realpathSync(target) !== target)) throw Error('Indirect path');
    }
    if (existsSync(target) && !lstatSync(target).isFile()) throw Error('Expected a file');
    return relative(root, target).replaceAll('\\', '/');
  });
  const keys = files.map(file => id(process.platform === 'win32' ? file.toLowerCase() : file));
  if (new Set(keys).size !== keys.length) throw Error('Duplicate scope');
  return { files, keys };
}
