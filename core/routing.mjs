import { selectContext } from './context.mjs';

const observedVersions = { agy: '1.6.5', claude: '2.1.358', omp: '19.9.1' };
const specialists = ['qa', 'backend', 'browser'];

export function route(registration, { files, wording = false, roles: requested = [], maxReworks = 2 }, root) {
  if (registration?.dataset !== 'demo' || !Object.hasOwn(observedVersions, registration.host)) {
    throw Error('Routing requires a registered demo run');
  }
  if (!Array.isArray(files) || !files.length || !files.every(file => typeof file === 'string' && file.length)
    || typeof wording !== 'boolean' || ![0, 1, 2].includes(maxReworks)
    || !Array.isArray(requested) || requested.length > specialists.length
    || !requested.every(role => specialists.includes(role)) || new Set(requested).size !== requested.length) {
    throw Error('Invalid routing options');
  }

  const { profile, context, backend } = selectContext(registration, files, requested, wording, root);
  const reasons = { coding: wording ? 'Limit edits to wording and check the changed text.' : 'Own all edits in the authorized scope.' };
  const manual = [];
  if (observedVersions[registration.host] !== registration.hostVersion) {
    manual.push('Recheck capabilities for this host version, installation and permissions before relying on host tools.');
  }
  if (!wording) {
    const ui = profile === 'react' || profile === 'fullstack';
    if (requested.includes('qa')) reasons.qa = 'Derive independent expected results from the requirement before reviewing the solution.';
    if (requested.includes('backend') && backend) {
      reasons.backend = backend === 'go'
        ? 'Trace the Go package and check its behavior against the contract without editing.'
        : 'Trace Laravel validation, service and ORM boundaries without editing or running database fixtures.';
    }
    if (ui) {
      manual.push('Use the repository React rules for the UI scope only.');
      if (requested.includes('browser')) reasons.browser = 'Compare the rendered UI and observed requests with expected results.';
      if (registration.kind === 'browser' || reasons.browser) {
        manual.push('Verify an authorized read-only local browser path first; report BLOCKED if unavailable.');
      }
    }
  }
  const roles = Object.keys(reasons);
  if (roles.length > 1) {
    manual.push('Dispatch and child IDs are unverified. Use the CLI to offer each read-only role to a named recipient, require their ack of the handoff ID, then record the result and evidence for that revision.');
  }
  return { profile, roles, reasons, writer: 'coding', context, manual, dispatch: 'manual', maxReworks };
}
