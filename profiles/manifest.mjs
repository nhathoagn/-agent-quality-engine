import { lstatSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function regular(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return false;
  if (!stat.isFile()) throw Error('Expected local file');
  return true;
}

export function nearest(dir, name, root) {
  for (;;) {
    const file = join(dir, name);
    if (regular(file)) return file;
    const parent = dirname(dir);
    if (dir === root || parent === dir) return null;
    dir = parent;
  }
}
