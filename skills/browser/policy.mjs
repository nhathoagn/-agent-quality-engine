import { get } from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export function reviewed(urls) {
  if (!Array.isArray(urls) || !urls.length) throw Error();
  const allowed = new Set();
  for (const url of urls) {
    if (typeof url !== 'string' || !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/[^#]*$/.test(url)
      || new URL(url).href !== url) throw Error();
    allowed.add(url);
  }
  return allowed;
}

function readOnce(url, signal) {
  return new Promise((resolve, reject) => {
    const path = url.slice(url.indexOf('/', 'http://'.length));
    const request = get(url, { agent: false, signal, path }, async response => {
      const status = response.statusCode;
      if (status >= 300 && status < 400 || response.headers['content-disposition']) {
        response.destroy();
        reject(Error());
        return;
      }
      try {
        const headers = { 'cache-control': 'no-store' };
        for (const key of ['content-type', 'content-encoding', 'access-control-allow-origin',
          'content-security-policy', 'x-content-type-options', 'x-frame-options', 'x-build', 'x-role', 'x-dataset']) {
          if (response.headers[key]) headers[key] = response.headers[key];
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of response) {
          size += chunk.length;
          if (size > 8 * 1024 * 1024) throw Error();
          chunks.push(chunk);
        }
        resolve({ status, headers, body: Buffer.concat(chunks, size) });
      } catch (error) {
        reject(error);
      }
    });
    request.on('error', reject);
    request.setTimeout(5000, () => request.destroy(Error()));
  });
}

export async function withBrowser(options, observe) {
  try {
    const { urls, locale = 'en-US', timezoneId = 'UTC', viewport } = options;
    const allowed = reviewed(urls);
    const { chromium } = require('playwright');
    const browser = await chromium.launch({
      proxy: { server: 'http://blocked.invalid:80' },
      args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
    });
    const controller = new AbortController();
    try {
      const context = await browser.newContext({ locale, timezoneId, viewport,
        acceptDownloads: false, serviceWorkers: 'block' });
      await context.routeWebSocket(/.*/, socket => socket.close());
      await context.route(/.*/, async route => {
        const request = route.request();
        const url = request.url();
        try {
          if (request.method() === 'GET' && allowed.has(url)) {
            const response = await readOnce(url, controller.signal);
            await route.fulfill(response);
            return;
          }
        } catch {
          if (controller.signal.aborted) return;
        }
        await route.abort('blockedbyclient');
      });
      const readJson = async url => {
        if (!allowed.has(url)) throw Error('Unreviewed URL');
        const { status, body } = await readOnce(url, controller.signal);
        return { status, data: JSON.parse(body.toString('utf8')) };
      };
      return await observe(await context.newPage(), readJson);
    } finally {
      controller.abort();
      await browser.close();
    }
  } catch {
    throw Error('BLOCKED: isolated browser observation unavailable');
  }
}
