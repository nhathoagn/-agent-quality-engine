import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileScope } from '../../core/checkpoint.mjs';

function localFile(dir, name) {
  fileScope(dir, [name]);
  return lstatSync(join(dir, name), { throwIfNoEntry: false });
}

function dependency(group, name) {
  const constraint = group?.[name];
  return typeof constraint === 'string' && constraint.trim() !== '';
}

export function detect(file, root = process.cwd()) {
  if (typeof file !== 'string' || !file.endsWith('.php')) {
    return { status: 'unsupported', reason: 'not-php-source' };
  }
  try {
    const boundary = realpathSync(root);
    const path = relative(boundary, resolve(boundary, file.replaceAll('\\', '/'))).replaceAll('\\', '/');
    const source = join(boundary, path);
    if (!localFile(boundary, path)) return { status: 'blocked', reason: 'missing-source' };
    if (path.split('/').some(part => /^(vendor|node_modules)$/i.test(part))) {
      return { status: 'unsupported', reason: 'dependency-source' };
    }
    let projectDir = dirname(source);
    let manifest;
    while (!(manifest = localFile(projectDir, 'composer.json'))) {
      if (projectDir === boundary) return { status: 'unsupported', reason: 'no-composer-project' };
      projectDir = dirname(projectDir);
    }
    if (manifest.size > 1024 * 1024) return { status: 'blocked', reason: 'oversized-manifest' };
    const composer = JSON.parse(readFileSync(join(projectDir, 'composer.json'), 'utf8'));
    if (!dependency(composer.require, 'laravel/framework')) {
      return { status: 'unsupported', reason: 'not-laravel' };
    }
    const target = relative(projectDir, source).replaceAll('\\', '/');
    if (!/^(app|bootstrap|config|database|resources|routes|tests)\//.test(target) ||
        !localFile(projectDir, 'artisan') || !localFile(projectDir, 'bootstrap/app.php')) {
      return { status: 'unsupported', reason: 'not-laravel-app-layout' };
    }
    const runners = [];
    for (const pkg of ['phpunit/phpunit', 'pestphp/pest']) {
      if (dependency(composer.require, pkg) || dependency(composer['require-dev'], pkg)) {
        runners.push(pkg.split('/')[1]);
      }
    }
    const profile = { status: 'ready', projectDir, source, framework: composer.require['laravel/framework'], runners };
    if (composer.autoload?.files || composer['autoload-dev']?.files) profile.autoloadFiles = true;
    return profile;
  } catch {
    return { status: 'blocked', reason: 'unsafe-or-unreadable-source-or-config' };
  }
}
