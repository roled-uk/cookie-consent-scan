import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { parseArgs, exitCode, runCli } from '../src/cli.js';
import { BrowserStartError } from '../src/scan.js';

test('argument defaults, bare hosts, multiple URLs and options', () => {
  assert.deepEqual(parseArgs(['example.com', 'http://www.example.com:8080/path']), {
    urls: ['https://example.com/', 'http://www.example.com:8080/path'],
    options: { wait: 5000, timeout: 30000, failOn: 'fail', format: 'text' },
  });
  assert.deepEqual(parseArgs(['--markdown', '--wait', '0', '--timeout', '1000', '--user-agent', 'Example/1', '--fail-on', 'warn', 'example.com']).options,
    { wait: 0, timeout: 1000, userAgent: 'Example/1', failOn: 'warn', format: 'markdown' });
  assert.equal(parseArgs(['--json', 'example.com']).options.format, 'json');
  assert.equal(parseArgs(['--', 'example.com']).urls[0], 'https://example.com/');
});

test('invalid usage is rejected before scanning', async () => {
  const cases = [[], ['--unknown'], ['--json', '--markdown', 'example.com'], ['--json', '--json', 'example.com'],
    ['--wait'], ['--wait', '-1', 'example.com'], ['--wait', '1.5', 'example.com'], ['--wait', 'NaN', 'example.com'],
    ['--wait', '9007199254740992', 'example.com'], ['--timeout', '2147483648', 'example.com'], ['--timeout', '0', 'example.com'],
    ['--user-agent'], ['--user-agent', '--json', 'example.com'], ['--fail-on', 'error', 'example.com'],
    ['ftp://example.com'], ['https://'], ['https://user:password@example.com'], ['http://example.com:bad']];
  for (const args of cases) {
    const output = [];
    const code = await runCli(args, { stdout: { write: text => output.push(text) }, stderr: { write: text => output.push(text) }, scan: () => assert.fail('Must not scan invalid arguments') });
    assert.equal(code, 2, JSON.stringify(args));
    assert.ok(output.join('').length > 0);
  }
});

test('every exit threshold, including ERROR and none', () => {
  for (const severity of ['pass', 'warn', 'fail', 'error']) {
    const summary = { pass: 0, warn: 0, fail: 0, error: 0, [severity]: 1 };
    assert.equal(exitCode(summary, 'fail'), ['fail', 'error'].includes(severity) ? 1 : 0);
    assert.equal(exitCode(summary, 'warn'), severity === 'pass' ? 0 : 1);
    assert.equal(exitCode(summary, 'none'), 0);
  }
});

test('CLI formats a scan and returns its threshold result', async () => {
  for (const severity of ['PASS', 'WARN', 'FAIL', 'ERROR']) {
    for (const failOn of ['fail', 'warn', 'none']) {
      const stdout = [];
      const stderr = [];
      const code = await runCli(['example.com', '--json', '--wait', '0', '--fail-on', failOn], {
        stdout: { write: text => stdout.push(text) }, stderr: { write: text => stderr.push(text) },
        scan: async (urls, options) => {
          assert.deepEqual(urls, ['https://example.com/']);
          assert.equal(options.wait, 0);
          return { scannedAt: '2026-01-01T00:00:00.000Z', results: [], summary: { pass: 0, warn: 0, fail: 0, error: 0, [severity.toLowerCase()]: 1 } };
        },
      });
      const expected = failOn === 'none' || severity === 'PASS' || (failOn === 'fail' && severity === 'WARN') ? 0 : 1;
      assert.equal(code, expected, `${severity}/${failOn}`);
      assert.deepEqual(stderr, []);
      assert.equal(JSON.parse(stdout.join('')).summary[severity.toLowerCase()], 1);
    }
  }
});

test('Chromium startup failure returns 2 and an installation hint', async () => {
  const stderr = [];
  const code = await runCli(['example.com'], {
    stdout: { write: () => assert.fail('Unexpected standard output') },
    stderr: { write: text => stderr.push(text) },
    scan: async () => { throw new BrowserStartError(); },
  });
  assert.equal(code, 2);
  assert.match(stderr.join(''), /npx playwright install chromium/);
});

test('executable entry point supports help, version and usage error exit codes offline', () => {
  for (const [args, code, pattern] of [[['--help'], 0, /Usage: cookie-consent-scan/], [['--version'], 0, /^\d+\.\d+\.\d+\s*$/], [[], 2, /Provide at least one URL/], [['--invalid'], 2, /Unknown option/]]) {
    const child = spawnSync(process.execPath, ['bin/cookie-consent-scan.js', ...args], { encoding: 'utf8', cwd: new URL('../', import.meta.url) });
    assert.equal(child.status, code, child.stderr);
    assert.match(child.stdout + child.stderr, pattern);
  }
});
