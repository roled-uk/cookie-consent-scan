import test from 'node:test';
import assert from 'node:assert/strict';
import { formatReport } from '../src/report.js';

const scannedAt = '2026-01-01T00:00:00.000Z';
const cookie = { name: '_ga', value: 'cookie-value-must-never-appear', domain: '.example.com', path: '/', expires: 1767398400, secure: true, httpOnly: false, sameSite: 'Lax', category: 'analytics', thirdParty: false };
const report = {
  scannedAt,
  results: [{ url: 'https://example.com/', finalUrl: 'https://www.example.com/', status: 200, result: 'FAIL',
    cookies: [cookie, { ...cookie, name: 'CookieConsent', expires: -1, category: 'consent' }],
    trackers: [{ name: 'Google Analytics', category: 'analytics', count: 2, firstUrl: 'www.google-analytics.com/g/collect' }],
    storage: { local: ['preferences'], session: ['visit'] }, error: null }],
  summary: { pass: 0, warn: 0, fail: 1, error: 0 },
};

test('JSON has the requested schema and never includes cookie values', () => {
  const output = formatReport(report, 'json');
  const parsed = JSON.parse(output);
  const expected = structuredClone(report);
  for (const item of expected.results[0].cookies) delete item.value;
  assert.deepEqual(parsed, expected);
  assert.equal(output.includes(cookie.value), false);
});

test('text report groups cookies, reports expiry, flags, trackers and storage', () => {
  const output = formatReport(report);
  assert.equal(output, `FAIL https://example.com/

Final URL: https://www.example.com/ (HTTP 200)

Cookies

consent:
- CookieConsent | .example.com | session | secure=true httpOnly=false sameSite=Lax

analytics:
- _ga | .example.com | 2 days | secure=true httpOnly=false sameSite=Lax

Tracker requests
- Google Analytics | analytics | 2 request(s) | www.google-analytics.com/g/collect

Storage keys
local: preferences
session: visit

Summary: 0 PASS, 0 WARN, 1 FAIL, 0 ERROR
`);
  assert.equal(output.includes(cookie.value), false);
});

test('Markdown report has headings, complete findings and escaped page content', () => {
  const output = formatReport(report, 'markdown');
  assert.ok(output.startsWith('# Cookie consent scan\n\nScanned: 2026-01-01T00:00:00.000Z\n\n## FAIL https://example.com/'));
  for (const text of ['### Cookies', '### Tracker requests', '### Storage keys', 'consent:', 'analytics:', '2 days', 'session', 'secure=true httpOnly=false sameSite=Lax', 'Google Analytics', '2 request(s)', 'local: preferences', 'session: visit', 'Summary: 0 PASS, 0 WARN, 1 FAIL, 0 ERROR']) assert.ok(output.includes(text), text);
  assert.equal(output.includes(cookie.value), false);
  const hostile = structuredClone(report);
  hostile.results[0].storage.local = ['<script>|[link](example.com)\n## injected'];
  const escaped = formatReport(hostile, 'markdown');
  assert.ok(escaped.includes('&#60;script&#62;&#124;&#91;link&#93;(example.com) ## injected'));
  assert.equal(escaped.includes('<script>'), false);
});

test('empty findings, third-party cookies and errors are represented in all formats', () => {
  const fixture = structuredClone(report);
  fixture.results.push({ url: 'https://example.com/error', finalUrl: 'https://example.com/error', status: null, result: 'ERROR', cookies: [], trackers: [], storage: { local: [], session: [] }, error: 'Navigation failed' });
  fixture.summary.error = 1;
  fixture.results[0].cookies[0].thirdParty = true;
  for (const format of ['text', 'markdown']) {
    const output = formatReport(fixture, format);
    for (const text of ['third-party', '(HTTP unknown)', 'Error: Navigation failed', 'None', 'local: None', 'session: None', '1 ERROR']) assert.ok(output.includes(text), text);
  }
  assert.equal(JSON.parse(formatReport(fixture, 'json')).results[1].error, 'Navigation failed');
});
