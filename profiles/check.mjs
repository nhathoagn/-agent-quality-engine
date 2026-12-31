import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileScope } from '../core/checkpoint.mjs';
import { detect as go } from './golang/detect.mjs';
import { detect as laravel } from './laravel/detect.mjs';
import { nearest, regular } from './manifest.mjs';

function react(source, root, scope) {
  if (/\.[cm]?[jt]s$/i.test(source) && scope !== 'react' &&
      !/(?:^|[\\/])(?:ui|web|frontend|client|components|pages)[\\/]/i.test(source.slice(root.length))) {
    return { status: 'unsupported', reason: 'no-ui-scope' };
  }
  const manifest = nearest(dirname(source), 'package.json', root);
  if (!manifest) return { status: 'unsupported', reason: 'missing-package' };
  const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
  const deps = [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies];
  if (deps.some(group => group?.['@nestjs/core'] || group?.['@nestjs/common']) ||
      !deps.some(group => typeof group?.react === 'string' && group.react.trim())) {
    return { status: 'unsupported', reason: 'no-unambiguous-react-package' };
  }
  return { status: 'ready' };
}

export function checkProfile(file, root = process.cwd(), scope = 'fullstack') {
  try {
    root = realpathSync(root);
    [file] = fileScope(root, [file]).files;
  } catch {
    return { status: 'blocked', reason: 'invalid-project-path' };
  }
  const profile = file.endsWith('.go') ? 'go' : file.endsWith('.php') ? 'laravel'
    : /\.(?:[cm]?[jt]sx?|html|css|scss)$/i.test(file) ? 'react' : null;
  if (!profile || (scope !== 'fullstack' && scope !== profile)) {
    return { status: 'unsupported', reason: 'outside-profile' };
  }
  try {
    const source = resolve(root, file);
    if (!regular(source)) return { status: 'blocked', reason: 'missing-source' };
    const result = profile === 'go' ? go(source, root) : profile === 'laravel' ? laravel(source, root) : react(source, root, scope);
    return result.status === 'ready' ? { status: 'ready', profile } : result;
  } catch {
    return { status: 'blocked', reason: 'unreadable-source-or-manifest' };
  }
}
