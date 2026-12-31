import { lstatSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { detect } from './detect.mjs';

const key = "'[a-zA-Z_][a-zA-Z_0-9]{0,63}'";
const scalar = "(?:null|true|false|-?(?:0|[1-9][0-9]{0,8})|'[a-zA-Z0-9_ ]{0,64}')";
const entry = new RegExp(`^${key} => ${scalar}$`);
const assertion = new RegExp(`^\\(\\$input\\[${key}\\] \\?\\? ${scalar}\\) !== ${scalar}$`);

function pureInput(source) {
  const lines = source.replaceAll('\r\n', '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (lines.shift() !== '<?php' || lines.pop() !== "echo 'ok';" || !lines.length || lines.length % 2) return;
  for (let index = 0; index < lines.length; index += 2) {
    const fields = /^\$input = \[(.*)\];$/.exec(lines[index]);
    const checks = /^if \((.+)\) exit\(1\);$/.exec(lines[index + 1]);
    if (!fields || !checks || (fields[1] && !fields[1].split(', ').every(item => entry.test(item))) ||
        !checks[1].split(' || ').every(item => assertion.test(item))) return;
  }
  return `<?php\n${lines.join('\n')}\necho 'ok';\n`;
}

const setup = [
  'phpunit.xml', 'phpunit.xml.dist', 'phpunit.dist.xml', 'pest.php',
  'tests/Pest.php', 'tests/TestCase.php', 'tests/bootstrap.php', 'tests/Helpers.php',
];

export function checks(file, root = process.cwd()) {
  const profile = detect(file, root);
  if (profile.status !== 'ready') return { ...profile, commands: [] };
  const { projectDir, source } = profile;
  const deny = reason => ({ ...profile, status: 'blocked', reason, commands: [] });
  const path = relative(projectDir, source).replaceAll('\\', '/');
  if (!/^tests\/Unit\/[^/]+Test\.php$/.test(path)) return deny('not-unit-test');
  try {
    if (profile.autoloadFiles || setup.some(name => lstatSync(join(projectDir, name), { throwIfNoEntry: false }))) {
      return deny('untrusted-test-setup');
    }
    const stat = lstatSync(source);
    if (!stat.isFile() || stat.size > 65536) return deny('invalid-test-source');
    const input = pureInput(readFileSync(source, 'utf8'));
    if (!input) return deny('untrusted-test-fixture');
    return {
      ...profile,
      commands: [{ name: 'pure-input', command: 'php', args: ['-n'], input, cwd: projectDir }],
    };
  } catch {
    return deny('unreadable-test-or-setup');
  }
}
