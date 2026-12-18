import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from 'playwright';
import { scanUrls } from '../src/scan.js';

let browser;
let server;
let base;
const observations = [];
before(async () => {
  server = http.createServer((request, response) => {
    observations.push({ path: request.url, userAgent: request.headers['user-agent'], language: request.headers['accept-language'] });
    if (request.url === '/error') { request.socket.destroy(); return; }
    if (request.url === '/slow') return;
    if (request.url === '/redirect') { response.writeHead(302, { location: '/consent' }); response.end(); return; }
    if (request.url === '/redirect-host') { response.writeHead(302, { location: `http://localhost:${server.address().port}/final` }); response.end(); return; }
    if (request.url === '/final') { response.writeHead(201, { 'content-type': 'text/html', 'set-cookie': 'unknown=secret-cookie-value; Path=/' }); response.end(); return; }
    if (request.url === '/http-error') { response.writeHead(503, { 'content-type': 'text/html' }); response.end('<p>Unavailable</p>'); return; }
    const pages = {
      '/clean': '<p>Clean</p>',
      '/analytics': `<script>document.cookie = '_ga=secret-cookie-value; Path=/'; localStorage.setItem('preferences', 'secret-storage-value'); sessionStorage.setItem('visit', 'secret-storage-value');</script>`,
      '/late': `<script>setTimeout(() => { document.cookie = '_gid=secret-cookie-value; Path=/'; }, 50);</script>`,
      '/tracker': '<img src="https://www.google-analytics.com/g/collect?example=1"><img src="https://www.google-analytics.com/g/collect?example=2">',
      '/tag-manager': '<script src="https://www.googletagmanager.com/gtm.js"></script>',
      '/consent': `<script>document.cookie = 'CookieConsent=secret-cookie-value; Path=/';</script>`,
      '/third-party-cookie': '<script src="https://tracker.example.com/script.js"></script>',
      '/domain-cookie': '<script src="https://metrics.hotjar.com/script.js"></script>',
      '/cookieless': '<script src="https://plausible.io/js/script.js"></script>',
      '/interactions': `<button onclick="document.cookie='_ga=clicked'">Accept</button><script>for (const event of ['click', 'scroll', 'pointerdown', 'keydown']) addEventListener(event, () => document.cookie='_ga=interaction');</script>`,
      '/frame': '<iframe src="https://frame.example.com/"></iframe>',
    };
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(pages[request.url] ?? '<p>Example</p>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  if (browser) await browser.close();
  if (server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

async function setupContext(context) {
  // An explicit allowlist keeps every test offline, including unexpected requests.
  await context.route('**/*', route => {
    if (['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname)) return route.continue();
    return route.abort();
  });
  await context.route('https://www.google-analytics.com/**', route => route.fulfill({ status: 200, body: '' }));
  await context.route('https://www.googletagmanager.com/**', route => route.fulfill({ status: 200, body: '' }));
  await context.route('https://plausible.io/**', route => route.fulfill({ status: 200, body: '' }));
  await context.route('https://frame.example.com/', route => route.fulfill({
    status: 200, contentType: 'text/html',
    body: `<script>localStorage.setItem('frame-local', 'secret-storage-value'); sessionStorage.setItem('frame-session', 'secret-storage-value');</script>`,
  }));
  for (const host of ['tracker.example.com', 'metrics.hotjar.com']) {
    await context.route(`https://${host}/script.js`, route => route.fulfill({
      status: 200, contentType: 'application/javascript', body: '',
      headers: { 'set-cookie': 'unknown=secret-cookie-value; Path=/; Secure; HttpOnly; SameSite=None' },
    }));
  }
}
const scan = (paths, options = {}) => scanUrls(paths.map(path => `${base}${path}`), { browser, wait: 200, setupContext, ...options });

test('core pre-consent journeys, context isolation and recovery from network errors', async () => {
  const report = await scan(['/clean', '/analytics', '/tracker', '/tag-manager', '/consent', '/error', '/clean']);
  assert.deepEqual(report.results.map(result => result.result), ['PASS', 'FAIL', 'FAIL', 'WARN', 'PASS', 'ERROR', 'PASS']);
  assert.deepEqual(report.summary, { pass: 3, warn: 1, fail: 2, error: 1 });
  assert.equal(report.results[1].cookies[0].category, 'analytics');
  assert.equal(report.results[1].cookies[0].name, '_ga');
  assert.deepEqual(report.results[1].storage, { local: ['preferences'], session: ['visit'] });
  assert.deepEqual(report.results[2].trackers, [{ name: 'Google Analytics', category: 'analytics', count: 2, firstUrl: 'www.google-analytics.com/g/collect' }]);
  assert.equal(report.results[3].trackers[0].name, 'Google Tag Manager');
  assert.equal(report.results[4].cookies[0].category, 'consent');
  assert.ok(report.results[5].error);
  assert.equal(report.results[5].status, null);
  assert.deepEqual(report.results[6].cookies, []);
  assert.deepEqual(report.results[6].storage, { local: [], session: [] });
  assert.equal(JSON.stringify(report).includes('secret-cookie-value'), false);
  assert.equal(JSON.stringify(report).includes('secret-storage-value'), false);
});

test('all-domain cookies include an offline third-party Set-Cookie response', async () => {
  const report = await scan(['/third-party-cookie', '/domain-cookie']);
  assert.deepEqual(report.results.map(result => result.result), ['WARN', 'FAIL']);
  for (const result of report.results) {
    assert.equal(result.cookies.length, 1);
    assert.equal(result.cookies[0].thirdParty, true);
    assert.equal(result.cookies[0].httpOnly, true);
    assert.equal(result.cookies[0].secure, true);
    assert.equal(result.cookies[0].sameSite, 'None');
  }
  assert.equal(report.results[0].cookies[0].domain, 'tracker.example.com');
  assert.equal(report.results[0].cookies[0].category, 'unclassified');
  assert.equal(report.results[1].cookies[0].domain, 'metrics.hotjar.com');
  assert.equal(report.results[1].cookies[0].category, 'analytics');
});

test('late tags, redirects, cookieless analytics, top-frame storage and no interaction', async () => {
  const report = await scan(['/late', '/redirect', '/redirect-host', '/cookieless', '/interactions', '/frame', '/http-error']);
  assert.deepEqual(report.results.map(result => result.result), ['FAIL', 'PASS', 'PASS', 'PASS', 'PASS', 'PASS', 'PASS']);
  assert.equal(report.results[1].finalUrl, `${base}/consent`);
  assert.equal(report.results[1].status, 200);
  assert.equal(report.results[2].finalUrl, `http://localhost:${server.address().port}/final`);
  assert.equal(report.results[2].status, 201);
  assert.equal(report.results[2].cookies[0].thirdParty, false);
  assert.equal(report.results[3].trackers[0].category, 'cookieless-analytics');
  assert.deepEqual(report.results[5].storage, { local: [], session: [] });
  assert.equal(report.results[6].status, 503);
});

test('context settings and navigation timeout are configurable', async () => {
  const report = await scan(['/clean', '/slow', '/clean'], {
    timeout: 500, userAgent: 'ExampleConsentAudit/1.0',
    setupContext: async context => {
      await setupContext(context);
      context.on('page', page => assert.deepEqual(page.viewportSize(), { width: 1280, height: 800 }));
    },
  });
  assert.deepEqual(report.results.map(result => result.result), ['PASS', 'ERROR', 'PASS']);
  assert.match(report.results[1].error, /Timeout/);
  const requests = observations.filter(item => item.userAgent === 'ExampleConsentAudit/1.0');
  assert.ok(requests.length >= 3);
  assert.ok(requests.every(item => item.language.startsWith('en-GB')));
});
