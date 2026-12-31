import { withBrowser } from './policy.mjs';
import { correlate } from './correlate.mjs';
import { unique } from '../../core/oracle.mjs';

async function observe(page, { url, endpoints, label }) {
  const pending = page.waitForResponse(response => {
    const target = new URL(response.url());
    return endpoints.includes(target.origin + target.pathname) && response.request().frame() === page.mainFrame();
  }, { timeout: 5000 });
  const [response] = await Promise.all([pending, page.goto(url, { timeout: 5000 })]);
  const main = page.getByRole('main');
  await main.locator('[data-ready]').waitFor({ state: 'visible', timeout: 5000 });
  const alert = page.getByRole('alert');
  const list = page.getByRole('list', { name: label, exact: true });
  const query = new URL(response.url()).searchParams;
  const request = Object.fromEntries(query);
  if (Object.keys(request).some(key => query.getAll(key).length !== 1)) throw Error('Ambiguous filter');
  const ui = await main.evaluate(el => ({ build: el.dataset.build, role: el.dataset.role, dataset: el.dataset.dataset,
    locale: navigator.language, timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone,
    viewport: { width: innerWidth, height: innerHeight } }));
  const displayed = await main.getByRole('heading', { level: 1 }).innerText({ timeout: 2000 });
  const headers = response.headers();
  const api = { ...ui, build: headers['x-build'], role: headers['x-role'], dataset: headers['x-dataset'] };
  const rendered = await alert.isVisible() ? { field: await alert.innerText() } : await list.isVisible()
    ? { rows: await list.getByRole('listitem').allInnerTexts() } : null;
  const payload = await response.json();
  return { ui, api, request, response: { ...payload, status: response.status() }, rendered, displayed };
}

export async function observeFilters({ urls, scope, cases }) {
  const { locale, timezoneId, viewport } = scope;
  unique(cases);
  if (!timezoneId || !cases.length || cases.length > 50 ||
      cases.some(c => !urls.includes(c.url) || !c.label || !Array.isArray(c.endpoints))) {
    throw Error('Invalid filter plan');
  }
  return withBrowser({ urls, locale, timezoneId, viewport }, async page => {
    const findings = [];
    const canonicalZone = await page.evaluate(timeZone =>
      Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone, timezoneId);
    const expectedScope = { ...scope, timezoneId: canonicalZone };
    for (const item of cases) {
      const observation = await observe(page, item);
      const { finding } = correlate({ scope: expectedScope, expected: item.expected, observation });
      findings.push({ id: item.id, finding });
    }
    return findings;
  });
}
