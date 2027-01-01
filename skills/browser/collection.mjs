import { isDeepStrictEqual } from 'node:util';
import { digest, unique } from '../../core/oracle.mjs';
import { compareCollection } from './correlate.mjs';
import { reviewed, withBrowser } from './policy.mjs';

const timeout = 10000;
const text = value => typeof value === 'string' && value.length <= 512 && Boolean(value.trim());
const field = key => text(key) && /^[A-Za-z0-9_-]+$/.test(key);

function rows(values, unordered) {
  if (!Array.isArray(values) || values.length > 1000 || !values.every(text)) throw Error('Invalid collection');
  return unordered ? [...values].sort() : values;
}

function screenCases({ screens = {}, cases }) {
  if (!screens || typeof screens !== 'object' || Array.isArray(screens) || Object.keys(screens).length > 50) {
    throw Error('Invalid screens');
  }
  for (const [name, screen] of Object.entries(screens)) {
    const { role, selector, dom, whiteSpace } = screen;
    if (!field(name) || !['link', 'table', 'detail'].includes(role) ||
        !text(selector) || selector.includes('>>') ||
        Object.keys(screen).some(k => !['role', 'selector', 'path', 'key', 'unordered', 'dom', 'whiteSpace'].includes(k)) ||
        (dom !== undefined && typeof dom !== 'boolean') ||
        (whiteSpace !== undefined && !['normal', 'nowrap', 'pre', 'pre-wrap', 'pre-line', 'break-spaces'].includes(whiteSpace))) {
      throw Error('Invalid screen');
    }
  }
  return cases.map(item => {
    if (item.screen === undefined) return item;
    if (!field(item.screen) || !Object.hasOwn(screens, item.screen) ||
        Object.keys(item).some(k => !['id', 'screen', 'url', 'requests', 'control', 'emptyText', 'expected'].includes(k))) {
      throw Error('Invalid screen reference');
    }
    return { ...item, ...screens[item.screen] };
  });
}

function prepare(plan) {
  const { urls, scope, cases, buildUrl, buildField } = plan;
  if (plan.mode !== 'collection' || !Array.isArray(urls) || urls.length > 2048 || urls.some(url => url.length > 4096)) {
    throw Error('Invalid collection plan');
  }
  const allowed = reviewed(urls);
  const origin = new URL(buildUrl).origin;
  if (!allowed.has(buildUrl) || urls.some(url => new URL(url).origin !== origin) ||
      !field(buildField) || ![scope.role, scope.dataset, scope.locale, scope.timezoneId].every(text) ||
      !['width', 'height'].every(k => Number.isInteger(scope.viewport?.[k]) && scope.viewport[k] > 0 && scope.viewport[k] <= 4096) ||
      !unique(cases).size || cases.length > 50) throw Error('Invalid observation scope');
  const input = { plan: digest(plan) };
  const items = screenCases(plan);
  const locked = items.map(item => {
    const { id, url, control, requests, label, role, path, key, expected } = item;
    const legacy = item.screen === undefined;
    if ((legacy && (!['list', 'combobox'].includes(role) || !text(label) || !text(item.heading) ||
          item.dom !== undefined || item.whiteSpace !== undefined)) ||
        !Array.isArray(requests) || requests.length > 20 || !requests.includes(control) ||
        ![url, ...requests].every(target => allowed.has(target)) || requests.includes(url) ||
        !Array.isArray(path) || path.length > 12 || !path.every(field) || (key !== undefined && !field(key)) ||
        !Number.isInteger(expected.status) || expected.status < 200 || expected.status > 599 ||
        [item.unordered, item.stripCount].some(flag => flag !== undefined && typeof flag !== 'boolean')) {
      throw Error('Invalid collection case');
    }
    rows(expected.rows, false);
    if (!expected.rows.length && !text(item.emptyText)) throw Error('Missing empty state');
    if (role === 'detail' && expected.rows.length !== 1) throw Error('Expected one detail value');
    const assertions = { status: expected.status, requestMatches: true, apiMatches: true, uiMatches: true };
    if (item.dom) assertions.domMatches = true;
    if (item.whiteSpace && expected.rows.length) assertions.whiteSpaceMatches = true;
    return { id, input, expected: assertions };
  });
  return { items, locked };
}

export function collectionPlan(plan) {
  return prepare(plan).locked;
}

export function scenarioKeys(plan) {
  const { items, locked } = prepare(plan);
  const origin = new URL(plan.buildUrl).origin;
  const relative = url => url.slice(origin.length);
  const inputHash = digest(locked[0].input);
  return new Map(items.map(item => {
    const key = digest({ scope: plan.scope, ...item, url: relative(item.url),
      control: relative(item.control), requests: item.requests.map(relative) });
    return [item.id, { inputHash, key }];
  }));
}

function responseRows(item, status, data) {
  for (const key of item.path) {
    if (!data || !Object.hasOwn(data, key)) throw Error('Missing collection');
    data = data[key];
  }
  if (item.role === 'detail') data = [data];
  if (!Array.isArray(data) || data.length > 1000) throw Error('Invalid collection');
  const values = item.key ? data.map(row => Object.hasOwn(row, item.key) ? row[item.key] : null) : data;
  return { status, rows: rows(values, item.unordered) };
}

function valueLocator(page, item) {
  if (item.role === 'combobox') return page.getByRole('listbox').getByRole('option');
  if (item.role === 'list') return page.getByRole('list', { name: item.label, exact: true }).getByRole('listitem');
  const root = item.role === 'detail' ? page : page.getByRole(item.role);
  return root.locator('css=' + item.selector).filter({ visible: true });
}

async function renderedRows(page, item) {
  const items = valueLocator(page, item);
  try {
    if (!item.expected.rows.length) {
      const empty = page.getByText(item.emptyText, { exact: true });
      await empty.or(items.first()).first().waitFor({ state: 'visible', timeout });
      if (await empty.isVisible() && !await items.count()) return { rendered: [] };
    }
    await items.first().waitFor({ state: 'visible', timeout });
  } catch {
    return null;
  }
  const values = await items.evaluateAll((nodes, { dom, whiteSpace }) => {
    if (!nodes.length || nodes.length > 1000) return null;
    return {
      labels: nodes.map(node => node.innerText),
      raw: dom ? nodes.map(node => node.textContent) : undefined,
      style: whiteSpace ? nodes.every(node => getComputedStyle(node).whiteSpace === whiteSpace) : undefined,
    };
  }, { dom: item.dom, whiteSpace: item.whiteSpace });
  if (!values || (item.role === 'detail' && values.labels.length !== 1)) return null;
  const labels = item.stripCount ? values.labels.map(value => value.replace(/ \(\d+\)$/, '')) : values.labels;
  return { rendered: rows(labels, item.unordered), raw: values.raw, style: values.style };
}

async function observe(page, readJson, item) {
  const navigate = async () => {
    const doc = await page.goto(item.url, { timeout });
    if (!doc?.ok()) throw Error('Document unavailable');
    if (item.heading) await page.getByRole('heading', { name: item.heading, exact: true }).waitFor({ state: 'visible', timeout });
  };
  const menu = item.role === 'combobox';
  if (menu) await navigate();
  const pending = page.waitForResponse(res => item.requests.includes(res.url()) && res.request().method() === 'GET' &&
    res.request().frame() === page.mainFrame(), { timeout });
  const [result] = await Promise.all([pending, menu
    ? page.getByRole('combobox', { name: item.label, exact: true }).press('ArrowDown', { timeout }) : navigate()]);
  const response = responseRows(item, result.status(), await result.json());
  const view = await renderedRows(page, item);
  const { status, data } = await readJson(item.control);
  const control = responseRows(item, status, data);
  const expected = { status: item.expected.status, rows: rows(item.expected.rows, item.unordered) };
  const resultView = compareCollection({ expected, requestMatches: result.url() === item.control, response, control,
    rendered: view?.rendered });
  if (!view) return resultView;
  const { actual } = resultView;
  if (item.dom) actual.domMatches = isDeepStrictEqual(rows(view.raw ?? [], item.unordered), expected.rows);
  if (item.whiteSpace && expected.rows.length) actual.whiteSpaceMatches = view.style;
  if (resultView.finding === 'MATCH' && (actual.domMatches === false || actual.whiteSpaceMatches === false)) {
    resultView.finding = 'FE_RENDER';
  }
  return resultView;
}

export async function runtimeCommit(plan, readJson) {
  const { status, data } = await readJson(plan.buildUrl);
  const commit = data?.[plan.buildField];
  if (status !== 200 || typeof commit !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) {
    throw Error('Invalid runtime build');
  }
  return commit;
}

export async function observeCollections(plan, expectedBuild) {
  const { items, locked } = prepare(plan);
  const { urls, scope: { locale, timezoneId, viewport } } = plan;
  const results = [];
  let build = expectedBuild;
  for (const [index, item] of items.entries()) {
    const result = await withBrowser({ urls, locale, timezoneId, viewport }, async (page, readJson) => {
      const checkBuild = async () => {
        const commit = await runtimeCommit(plan, readJson);
        if (build && build !== commit) throw Error('Unstable build');
        build = commit;
      };
      await checkBuild();
      const observation = await observe(page, readJson, item);
      await checkBuild();
      return observation;
    });
    results.push({ id: item.id, input: locked[index].input, kind: result.finding === 'UNSTABLE' ? 'blocked' : 'real', ...result });
  }
  return { environment: 'local', build, results };
}
