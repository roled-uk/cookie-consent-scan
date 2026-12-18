import { readFileSync } from 'node:fs';
import { scanUrls } from './scan.js';
import { formatReport } from './report.js';

const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const help = `Usage: cookie-consent-scan <url> [<url>...] [options]

Open each page in a fresh headless Chromium context without interacting.
Bare hosts use https://. Only HTTP and HTTPS URLs are accepted.

Options:
  --json              Output JSON
  --markdown          Output a Markdown report
  --wait <ms>         Wait after load (default: 5000)
  --timeout <ms>      Navigation timeout (default: 30000; minimum: 1)
  --user-agent <ua>   Override Playwright's default user agent
  --fail-on <level>   fail, warn or none (default: fail)
  --help              Show this help
  --version           Show the version

Exit codes: 0 OK; 1 threshold met (ERROR counts); 2 usage/startup error.
Install Chromium with: npx playwright install chromium
`;

export function parseArgs(args) {
  const options = { wait: 5000, timeout: 30000, failOn: 'fail', format: 'text' };
  const urls = [];
  let positional = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!positional && arg === '--') {
      positional = true;
      continue;
    }
    if (!positional && ['--help', '--version'].includes(arg)) {
      return { action: arg.slice(2) };
    }
    if (!positional && ['--json', '--markdown'].includes(arg)) {
      if (options.format !== 'text') throw new Error('Choose only one output format.');
      options.format = arg.slice(2);
    } else if (!positional && ['--wait', '--timeout', '--user-agent', '--fail-on'].includes(arg)) {
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value.`);
      if (arg === '--wait' || arg === '--timeout') {
        const number = Number(value);
        if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) ||
            number > 2147483647 || (arg === '--timeout' && number === 0)) {
          throw new Error(`${arg} requires a valid ${arg === '--timeout' ? 'positive' : 'non-negative'} integer in milliseconds.`);
        }
        options[arg.slice(2)] = number;
      } else if (arg === '--fail-on') {
        if (!['fail', 'warn', 'none'].includes(value)) throw new Error('--fail-on must be fail, warn or none.');
        options.failOn = value;
      } else {
        options.userAgent = value;
      }
    } else if (!positional && arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      let url;
      try {
        url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(arg) ? arg : `https://${arg}`);
        if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) {
          throw new Error();
        }
      } catch {
        throw new Error('Provide a valid HTTP or HTTPS URL without credentials.');
      }
      urls.push(url.href);
    }
  }
  if (!urls.length) throw new Error('Provide at least one URL. Use --help for usage.');
  return { urls, options };
}

export function exitCode(summary, failOn = 'fail') {
  if (failOn === 'none') return 0;
  return summary.fail || summary.error || (failOn === 'warn' && summary.warn) ? 1 : 0;
}

export async function runCli(args, {
  stdout = process.stdout,
  stderr = process.stderr,
  scan = scanUrls,
} = {}) {
  try {
    const parsed = parseArgs(args);
    if (parsed.action) {
      stdout.write(parsed.action === 'help' ? help : `${version}\n`);
      return 0;
    }
    const report = await scan(parsed.urls, parsed.options);
    stdout.write(formatReport(report, parsed.options.format));
    return exitCode(report.summary, parsed.options.failOn);
  } catch (error) {
    stderr.write(`${error.message}\n`);
    return 2;
  }
}
