import { categories } from './classify.js';

function expiry(expires, scannedAt) {
  if (expires <= 0) return 'session';
  const days = Math.max(0, Math.ceil((expires * 1000 - Date.parse(scannedAt)) / 86400000));
  return `${days} days`;
}
const flags = cookie => `secure=${cookie.secure} httpOnly=${cookie.httpOnly} sameSite=${cookie.sameSite}`;
const summaryLine = summary => `${summary.pass} PASS, ${summary.warn} WARN, ${summary.fail} FAIL, ${summary.error} ERROR`;
const escape = value => String(value)
  .replace(/[&<>|`*_[\]\\]/g, character => `&#${character.charCodeAt(0)};`)
  .replace(/[\r\n]/g, ' ');

// Whitelist report fields so cookie values cannot leak from caller-supplied data.
function safeReport(report) {
  return {
    scannedAt: report.scannedAt,
    results: report.results.map(result => ({
      url: result.url,
      finalUrl: result.finalUrl,
      status: result.status,
      result: result.result,
      cookies: result.cookies.map(cookie => ({
        name: cookie.name,
        domain: cookie.domain,
        path: cookie.path,
        expires: cookie.expires,
        secure: cookie.secure,
        httpOnly: cookie.httpOnly,
        sameSite: cookie.sameSite,
        category: cookie.category,
        thirdParty: cookie.thirdParty,
      })),
      trackers: result.trackers.map(({ name, category, count, firstUrl }) => ({ name, category, count, firstUrl })),
      storage: { local: result.storage.local, session: result.storage.session },
      error: result.error,
    })),
    summary: report.summary,
  };
}

export function formatReport(report, format = 'text') {
  report = safeReport(report);
  if (format === 'json') {
    return JSON.stringify(report, null, 2) + '\n';
  }
  const markdown = format === 'markdown';
  const show = value => markdown ? escape(value) : String(value).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
  const lines = markdown ? ['# Cookie consent scan', '', `Scanned: ${report.scannedAt}`, ''] : [];
  for (const result of report.results) {
    lines.push(
      `${markdown ? '## ' : ''}${result.result} ${show(result.url)}`,
      '',
      `Final URL: ${show(result.finalUrl)} (HTTP ${result.status ?? 'unknown'})`,
    );
    if (result.error) lines.push(`Error: ${show(result.error)}`);
    lines.push('', markdown ? '### Cookies' : 'Cookies');
    if (!result.cookies.length) lines.push('None');
    for (const category of categories) {
      const cookies = result.cookies.filter(cookie => cookie.category === category);
      if (!cookies.length) continue;
      lines.push('', `${category}:`);
      for (const cookie of cookies) {
        lines.push(`- ${show(cookie.name)} | ${show(cookie.domain)} | ${expiry(cookie.expires, report.scannedAt)} | ${show(flags(cookie))}${cookie.thirdParty ? ' | third-party' : ''}`);
      }
    }
    lines.push('', markdown ? '### Tracker requests' : 'Tracker requests');
    if (!result.trackers.length) lines.push('None');
    for (const tracker of result.trackers) {
      lines.push(`- ${show(tracker.name)} | ${show(tracker.category)} | ${tracker.count} request(s) | ${show(tracker.firstUrl)}`);
    }
    lines.push('', markdown ? '### Storage keys' : 'Storage keys');
    for (const key of ['local', 'session']) {
      const keys = result.storage[key];
      lines.push(`${key}: ${keys.length ? keys.map(show).join(', ') : 'None'}`);
    }
    lines.push('');
  }
  lines.push(`Summary: ${summaryLine(report.summary)}`);
  return lines.join('\n') + '\n';
}
