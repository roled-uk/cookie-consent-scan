import { isIP } from 'node:net';
import { cookieRules, trackers } from './trackers.js';

export const categories = [
  'necessary', 'consent', 'analytics', 'advertising', 'functional', 'unclassified',
];
const tracking = new Set(['analytics', 'advertising']);
const secondLevels = new Set(['co', 'org', 'ac', 'gov', 'com', 'net']);
const cleanHost = host => host.toLowerCase().replace(/^\./, '').replace(/\.$/, '');
const suffix = (host, domain) => host === domain || host.endsWith(`.${domain}`);

export function registrableHost(host) {
  host = cleanHost(host);
  if (isIP(host) || host.startsWith('[')) return host;
  const labels = host.split('.');
  const count = labels.at(-1).length === 2 && secondLevels.has(labels.at(-2)) ? 3 : 2;
  return labels.slice(-count).join('.');
}

export function isThirdParty(host, pageHost) {
  return registrableHost(host) !== registrableHost(pageHost);
}

export function classifyRequest(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  for (const [name, category, hosts, path] of trackers) {
    if (hosts.some(host => suffix(cleanHost(parsed.hostname), host)) && (!path || path.test(parsed.pathname))) {
      return { name, category };
    }
  }
  return null;
}

export function classifyCookie({ name, domain }) {
  // Prefixes provide transport restrictions, not evidence of a cookie's purpose.
  const bare = name.replace(/^__(?:Host|Secure)-/, '');
  for (const [category, patterns] of cookieRules) {
    if (patterns.some(pattern => pattern.test(name) || (bare !== name && pattern.test(bare)))) {
      return category;
    }
  }
  if (bare !== name && /^(?:session(?:id)?|sessid|sid)(?:[-_].*)?$/i.test(bare)) {
    return 'necessary';
  }
  // Request-only labels cannot establish the purpose of a cookie.
  for (const [, category, hosts] of trackers) {
    if (tracking.has(category) && hosts.some(host => suffix(cleanHost(domain), host))) {
      return category;
    }
  }
  return 'unclassified';
}

export function calculateResult({ cookies, trackers, error }) {
  if (error) return 'ERROR';
  if (cookies.some(cookie => tracking.has(cookie.category)) ||
      trackers.some(tracker => tracking.has(tracker.category))) {
    return 'FAIL';
  }
  if (cookies.some(cookie => cookie.thirdParty && cookie.category === 'unclassified') ||
      trackers.some(tracker => tracker.category === 'tag-manager')) {
    return 'WARN';
  }
  return 'PASS';
}

export function groupTrackers(requests) {
  const groups = new Map();
  for (const request of requests) {
    const tracker = classifyRequest(request.url);
    if (!tracker) continue;
    const key = `${tracker.name}:${tracker.category}`;
    if (groups.has(key)) {
      groups.get(key).count++;
    } else {
      const url = new URL(request.url);
      groups.set(key, {
        ...tracker,
        count: 1,
        firstUrl: `${url.host}${url.pathname}`,
      });
    }
  }
  return [...groups.values()];
}
