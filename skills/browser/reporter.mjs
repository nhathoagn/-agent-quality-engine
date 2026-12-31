import { fileURLToPath } from 'node:url';
import { digest, identifier } from '../../core/oracle.mjs';

export function browserConfig(projects, retries = 0) {
  if (!Array.isArray(projects) || !projects.length || new Set(projects).size !== projects.length
    || !Number.isSafeInteger(retries) || retries < 0) throw Error('Invalid browser run');
  return {
    projects: projects.map(name => ({ name: identifier(name) })),
    retries, workers: 1, quiet: true, preserveOutput: 'never',
    use: { trace: 'off', video: 'off', screenshot: 'off' },
    reporter: [[fileURLToPath(import.meta.url)]],
  };
}

export function safeCheck(check) {
  return async ({}, info) => {
    try {
      await check(info.retry);
    } catch {
      throw Error();
    }
  };
}

function annotation(test, type) {
  const matches = test.annotations.filter(item => item.type === type);
  const value = matches[0]?.description;
  if (matches.length !== 1 || typeof value !== 'string' || !value) throw Error('Missing browser identity');
  return digest(value);
}

export class BrowserReporter {
  #attempts = [];
  #blocked = false;

  printsToStdio() { return true; }

  onError() { this.#blocked = true; }

  onTestEnd(test, result) {
    try {
      this.#attempts.push({
        project: digest(identifier(test.parent.project().name)),
        case: annotation(test, 'case'), input: annotation(test, 'input'), title: digest(test.title),
        retry: result.retry, status: result.status,
      });
    } catch {
      this.#blocked = true;
    }
  }

  onEnd(result) {
    if (this.#blocked) return { status: 'failed' };
    process.stdout.write(JSON.stringify({ version: 1, status: result.status, attempts: this.#attempts }) + '\n');
  }
}

export default BrowserReporter;
