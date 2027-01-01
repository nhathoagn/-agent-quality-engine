import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { probeFile, readHook } from './core/probe.mjs';
import { baselineRuns, feedback, history, nextAttempt, prune, start, stop } from './core/store.mjs';
import { coordinate, preview, resume } from './core/orchestration.mjs';
import { report } from './core/report.mjs';
import { begin, collect, review, signingMessage } from './core/qa.mjs';
import { checkReviewers } from './core/approval.mjs';

function version(host) {
  const result = spawnSync(host, ['--version'], {
    timeout: 5000, maxBuffer: 8192, encoding: 'utf8', windowsHide: true,
  });
  if (result.error?.code === 'ENOENT') return 'missing';
  if (result.status !== 0) return 'unverified';
  return result.stdout.match(/\b\d+\.\d+\.\d+\b/)?.[0] ?? 'unverified';
}

switch (process.argv[2]) {
  case 'doctor':
    console.log(JSON.stringify({ node: process.versions.node, versions: {
      agy: version('agy'), claude: version('claude'), omp: version('omp'),
    }, runtime: 'unverified' }));
    break;
  case 'probe': {
    const token = randomUUID();
    const file = probeFile(token);
    writeFileSync(file, '', { flag: 'wx', mode: 0o600 });
    console.log(JSON.stringify({ token, file }));
    break;
  }
  case 'pilot': {
    try {
      if (process.argv.length !== 3 || process.stdin.isTTY) throw Error('Expected JSON');
      const { pilot } = await import('./core/pilot.mjs');
      console.log(JSON.stringify(pilot(await readHook())));
    } catch {
      console.error('AQE: BLOCKED. Check signed adjudications, project, phase, scope and groups. See tasks/pilot-results.md.');
      process.exitCode = 1;
    }
    break;
  }
  case 'route':
  case 'coordinate':
  case 'resume': {
    const [, , command, token] = process.argv;
    try {
      if (!token || process.argv.length !== 4) throw Error('Expected one run token');
      if (command === 'resume') {
        console.log(JSON.stringify(resume(token)));
        break;
      }
      const input = !process.stdin.isTTY && await readHook();
      if (!input) throw Error('Missing input');
      console.log(JSON.stringify(command === 'route' ? preview(token, input) : coordinate(token, input)));
    } catch {
      console.error('AQE: BLOCKED. Check registration, project settings, scope, recipient, budget and revision. See tasks/orchestration.md.');
      process.exitCode = 1;
    }
    break;
  }
  case 'qa-draft':
  case 'qa-confirm': {
    const [, , command, ticket, reviewHash] = process.argv;
    try {
      const confirm = command === 'qa-confirm';
      if (process.argv.length !== (confirm ? 5 : 3) || process.stdin.isTTY) throw Error();
      const { ticketDraft, confirmDraft } = await import('./core/ticket-draft.mjs');
      const request = await readHook();
      const result = confirm ? start(ticket, confirmDraft(request, ticket, reviewHash)) : ticketDraft(request);
      console.log(JSON.stringify(result));
    } catch {
      console.error('AQE: check ticket fields, missing answers and confirmation hash.');
      process.exitCode = 1;
    }
    break;
  }
  case 'qa-compare': {
    const format = process.argv[3] ?? 'md';
    try {
      if (process.argv.length > 4 || !['md', 'json'].includes(format) || process.stdin.isTTY) throw Error();
      const { before, after, beforePlan, afterPlan } = await readHook();
      const { compareTickets, comparisonMarkdown } = await import('./core/ticket-comparison.mjs');
      const { scenarioKeys } = await import('./skills/browser/collection.mjs');
      const report = compareTickets(before, after, beforePlan === undefined ? undefined : scenarioKeys(beforePlan),
        afterPlan === undefined ? undefined : scenarioKeys(afterPlan));
      console.log(format === 'md' ? comparisonMarkdown(report) : JSON.stringify(report));
    } catch {
      console.error('AQE: check report identity, oracle version and plan hashes.');
      process.exitCode = 1;
    }
    break;
  }
  case 'profile':
  case 'laravel-profile':
  case 'go-profile':
  case 'go-results':
  case 'browser-preflight':
  case 'browser-plan':
  case 'browser-filter':
  case 'browser-compare': {
    const [, , command, file] = process.argv;
    try {
      if (command === 'profile' || command.endsWith('-profile')) {
        if (!file || process.argv.length !== 4) throw Error('Expected file');
        const inspect = command === 'profile' ? (await import('./profiles/check.mjs')).checkProfile
          : command === 'go-profile' ? (await import('./profiles/golang/checks.mjs')).checks
          : (await import('./profiles/laravel/checks.mjs')).checks;
        console.log(JSON.stringify(inspect(file)));
        break;
      }
      const standalone = command === 'browser-preflight';
      const checked = command === 'browser-filter' && file === '--preflight';
      if (process.argv.length !== (standalone || checked ? 4 : 3) || process.stdin.isTTY) throw Error('Expected piped JSON');
      const input = await readHook();
      if (!input) throw Error('Invalid data');
      if (standalone || checked) {
        const { preflight } = await import('./skills/browser/preflight.mjs');
        const result = await preflight(standalone ? file : process.env.AQE_RUN, input);
        if (standalone) console.log(JSON.stringify(result));
        if (!result.ready) {
          if (checked) console.error(result.status);
          process.exitCode = 1;
        } else if (checked) {
          const { observeCollections } = await import('./skills/browser/collection.mjs');
          console.log(JSON.stringify(await observeCollections(input, result.commit)));
        }
      } else if (command === 'go-results') {
        const { results } = await import('./profiles/golang/results.mjs');
        console.log(JSON.stringify(results(input.lines, input.mappings)));
      } else if (command === 'browser-compare') {
        const { compare } = await import('./skills/browser/compare.mjs');
        console.log(JSON.stringify(compare(input.before, input.after)));
      } else if (command === 'browser-plan' || input.mode === 'collection') {
        const { collectionPlan, observeCollections } = await import('./skills/browser/collection.mjs');
        console.log(JSON.stringify(command === 'browser-plan' ? collectionPlan(input) : await observeCollections(input)));
      } else {
        const { observeFilters } = await import('./skills/browser/observe.mjs');
        console.log(JSON.stringify(await observeFilters(input)));
      }
    } catch {
      console.error('AQE: BLOCKED. Check local prerequisites, scope and input contract.');
      process.exitCode = 1;
    }
    break;
  }
  case 'qa-check':
  case 'qa-message': {
    const [, , command, actor, reviewer] = process.argv;
    try {
      if (process.argv.length !== 5) throw Error('Expected two identities');
      if (command === 'qa-check') {
        const result = checkReviewers({ actor, reviewer });
        console.log(JSON.stringify(result));
        if (!result.ready) process.exitCode = 1;
      } else {
        if (process.stdin.isTTY) throw Error('Missing draft');
        process.stdout.write(signingMessage(await readHook(), actor, reviewer));
      }
    } catch {
      console.error('AQE: check reviewer identities, registry and review draft.');
      process.exitCode = 1;
    }
    break;
  }
  case 'qa-solo':
  case 'qa-report': {
    const [, , command, token, format = 'md', ticket] = process.argv;
    try {
      if (!token || process.argv.length > 6 || !['md', 'json'].includes(format)) throw Error('Invalid report arguments');
      const { ticketReport, markdown } = await import('./core/ticket-report.mjs');
      const result = ticketReport(token, ticket, { solo: command === 'qa-solo' });
      console.log(format === 'md' ? markdown(result) : JSON.stringify(result));
    } catch {
      console.error('AQE: check the ticket ID, format and final QA attempt in this workspace.');
      process.exitCode = 1;
    }
    break;
  }
  case 'qa-begin':
  case 'qa-capture':
  case 'qa-review':
  case 'qa-status': {
    const [, , command, token] = process.argv;
    try {
      if (!token || process.argv.length !== 4) throw Error('Expected one token');
      const actions = { 'qa-begin': begin, 'qa-capture': collect, 'qa-review': review, 'qa-status': review };
      const needsData = command === 'qa-capture' || command === 'qa-review';
      const data = needsData && !process.stdin.isTTY ? await readHook() : undefined;
      if (needsData && !data) throw Error('Missing input');
      console.log(JSON.stringify(actions[command](token, data)));
    } catch {
      console.error('AQE: invalid QA input, workspace or attempt state. See skills/qa/references/case-design.md.');
      process.exitCode = 1;
    }
    break;
  }
  case 'register':
  case 'feedback':
  case 'baseline': {
    const [, , command, key] = process.argv;
    try {
      if (process.argv.length > 4) throw Error('Unexpected arguments');
      if (command === 'baseline') {
        const dataset = key ?? 'live';
        console.log(JSON.stringify(report(baselineRuns(dataset, Date.now()), dataset)));
      } else {
        if (!key || process.stdin.isTTY) throw Error('Missing input');
        const data = await readHook();
        if (!data) throw Error('Invalid JSON');
        const result = command === 'register' ? start(key, data) : feedback(key, data);
        console.log(JSON.stringify(result));
      }
    } catch {
      console.error('AQE: check dataset, JSON fields, stopped run and feedback revision. See tasks/baseline.md.');
      process.exitCode = 1;
    }
    break;
  }
  case 'start':
  case 'attempt':
  case 'history':
  case 'stop':
  case 'prune': {
    const commands = { start: ticket => start(ticket), attempt: nextAttempt, history, stop, prune };
    const [, , command, ...args] = process.argv;
    try {
      console.log(JSON.stringify(commands[command](...args)));
    } catch {
      console.error('AQE: check project, run token, phase, expiry and store access.');
      process.exitCode = 1;
    }
    break;
  }
  default:
    console.error('Usage: node cli.mjs doctor|probe|start [ticket]|register TICKET|feedback TOKEN|baseline [demo|live]|attempt TOKEN after|retry|rework|history TOKEN|stop TOKEN [done|cancel]|prune|qa-draft|qa-confirm TICKET HASH|qa-begin TOKEN|qa-capture TOKEN|qa-check ACTOR REVIEWER|qa-review TOKEN|qa-message ACTOR REVIEWER|qa-status TOKEN|qa-report TOKEN [md|json] [TICKET]|qa-solo TOKEN [md|json] [TICKET]|qa-compare [md|json]|profile FILE|laravel-profile FILE|go-profile FILE|go-results|browser-plan|browser-preflight TOKEN|browser-filter [--preflight]|browser-compare|route TOKEN|coordinate TOKEN|resume TOKEN|pilot');
    process.exitCode = 2;
}
