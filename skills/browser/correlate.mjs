import { isDeepStrictEqual as equal } from 'node:util';

export function compareCollection({ expected, requestMatches, response, control, rendered }) {
  const apiMatches = equal(response, expected);
  const controlMatches = equal(control, expected);
  const actual = { status: response.status, requestMatches, apiMatches };
  if (!rendered) return { finding: 'SELECTOR', actual, controlMatches };
  actual.uiMatches = equal(rendered, expected.rows);
  const reflectsApi = equal(rendered, response.rows);
  let finding;
  if (!requestMatches) {
    finding = controlMatches && !apiMatches && reflectsApi ? 'FE_REQUEST' : 'INCONCLUSIVE';
  } else if (!equal(control, response)) {
    finding = 'UNSTABLE';
  } else if (!apiMatches) {
    finding = reflectsApi ? 'API' : 'INCONCLUSIVE';
  } else {
    finding = actual.uiMatches ? 'MATCH' : 'FE_RENDER';
  }
  return { finding, actual, controlMatches };
}

export function correlate({ scope, expected, observation }) {
  const { ui, api, request, response, rendered } = observation;
  const dimensions = ['role', 'build', 'dataset', 'locale', 'timezoneId'];
  if (!dimensions.every(key => typeof scope[key] === 'string' && scope[key].trim()) ||
      !['width', 'height'].every(key => Number.isSafeInteger(scope.viewport?.[key]) && scope.viewport[key] > 0) ||
      !equal(ui, scope) || !equal(api, scope)) return { finding: 'STALE' };
  const { input, status, ...content } = expected;
  if (!input || !Number.isInteger(status) || !Object.keys(content).length || !request || !response) {
    return { finding: 'INCOMPLETE' };
  }
  if (!equal(input, request)) return { finding: 'FE_REQUEST' };
  if (!equal(response, { status, ...content })) return { finding: 'API' };
  if (!rendered) return { finding: 'SELECTOR' };
  const filterMatches = observation.displayed === 'Status: ' + (input.status ?? 'all');
  return { finding: filterMatches && equal(rendered, content) ? 'MATCH' : 'FE_RENDER' };
}
