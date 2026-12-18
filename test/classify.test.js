import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCookie, classifyRequest, registrableHost, isThirdParty, calculateResult, groupTrackers } from '../src/classify.js';

const cookieNames = {
  analytics: ['_ga', '_ga_EXAMPLE', '_gid', '_gat', '_gat_example', '__utma', '__utmb', '__utmc', '__utmz', '__utmt', '_hjSession_1', '_hjSessionUser_1', '_hjid', '_hjAbsoluteSessionInProgress', '_clck', '_clsk', 'CLID', 'ajs_anonymous_id', 'ajs_user_id', 'mp_example_mixpanel', '_pk_id.1', '_pk_ses.1', '__hstc', 'hubspotutk', '__hssc', '__hssrc'],
  advertising: ['_gcl_au', '_gcl_aw', 'IDE', 'test_cookie', 'DSID', 'NID', '_fbp', 'fr', '_uetsid', '_uetvid', 'MUID', 'li_sugr', 'bcookie', 'lidc', 'UserMatchHistory', '_ttp', '_tt_enable_cookie', '_pin_unauth', 'personalization_id', 'muc_ads'],
  consent: ['CookieConsent', 'OptanonConsent', 'OptanonAlertBoxClosed', 'cookielawinfo-accepted', 'cmplz_policy', 'euconsent-v2', 'cookie-agreed', 'cookie-agreed-version', 'cookieyes-consent', 'borlabs-cookie', 'didomi_token', '__cmpcc', '__cmpcc_example'],
  necessary: ['PHPSESSID', 'JSESSIONID', 'ASP.NET_SessionId', 'SESSexample', 'SSESSexample', 'wordpress_test_cookie', 'wp-wpml_current_language', 'XSRF-TOKEN', 'csrftoken', '__cf_bm', 'cf_clearance', '__cfruid', 'AWSALB', 'AWSALBCORS', '__Host-session', '__Secure-sessionid', '__Host-sid', '__Secure-PHPSESSID'],
};
for (const [category, names] of Object.entries(cookieNames)) {
  test(`classifies every ${category} cookie rule`, () => {
    for (const name of names) assert.equal(classifyCookie({ name, domain: 'example.com' }), category, name);
  });
}

test('cookie names take priority over domains; secure prefixes do not hide trackers', () => {
  assert.equal(classifyCookie({ name: 'CookieConsent', domain: '.doubleclick.net' }), 'consent');
  assert.equal(classifyCookie({ name: '_ga', domain: '.doubleclick.net' }), 'analytics');
  assert.equal(classifyCookie({ name: '__Host-_ga', domain: 'example.com' }), 'analytics');
  assert.equal(classifyCookie({ name: '__Secure-_fbp', domain: 'example.com' }), 'advertising');
  for (const name of ['__Host-preferences', '__Secure-id', '_gaLookalike', '__utmx', 'prefix_ga', 'session', 'unknown']) {
    assert.equal(classifyCookie({ name, domain: 'example.com' }), 'unclassified', name);
  }
});

const trackerCases = [
  ['Google Analytics', 'analytics', ['google-analytics.com', 'analytics.google.com']],
  ['Google Tag Manager', 'tag-manager', ['googletagmanager.com']],
  ['Google Ads', 'advertising', ['doubleclick.net', 'googleadservices.com', 'googlesyndication.com']],
  ['Meta Pixel', 'advertising', ['connect.facebook.net', 'facebook.com/tr']],
  ['Hotjar', 'analytics', ['hotjar.com', 'hotjar.io']],
  ['Microsoft Clarity', 'analytics', ['clarity.ms']],
  ['Microsoft Advertising', 'advertising', ['bat.bing.com']],
  ['LinkedIn Insight', 'advertising', ['snap.licdn.com', 'px.ads.linkedin.com']],
  ['TikTok Pixel', 'advertising', ['analytics.tiktok.com']],
  ['X Ads', 'advertising', ['static.ads-twitter.com', 'analytics.twitter.com']],
  ['Pinterest Tag', 'advertising', ['ct.pinterest.com']],
  ['HubSpot', 'analytics', ['js.hs-analytics.net', 'js.hs-scripts.com']],
  ['Segment', 'analytics', ['cdn.segment.com']],
  ['Mixpanel', 'analytics', ['cdn.mxpnl.com', 'api-js.mixpanel.com']],
  ['Crazy Egg', 'analytics', ['script.crazyegg.com']],
  ['Plausible', 'cookieless-analytics', ['plausible.io']],
  ['Cloudflare Web Analytics', 'cookieless-analytics', ['static.cloudflareinsights.com']],
];
for (const [name, category, hosts] of trackerCases) {
  test(`classifies ${name} requests and domain cookies`, () => {
    for (const host of hosts) {
      for (const prefix of ['', 'sub.']) {
        assert.deepEqual(classifyRequest(`https://${prefix}${host}?example=1`), { name, category });
      }
      const domain = new URL(`https://${host}`).hostname;
      const cookieCategory = ['analytics', 'advertising'].includes(category) ? category : 'unclassified';
      assert.equal(classifyCookie({ name: 'unknown', domain: `.${domain.toUpperCase()}` }), cookieCategory);
      assert.equal(classifyRequest(`https://${domain}.example.com/tr`), null);
      assert.equal(classifyCookie({ name: 'unknown', domain: `${domain}.example.com` }), 'unclassified');
    }
  });
}

test('tracker URL boundaries and Meta Pixel path restriction', () => {
  for (const url of ['invalid', 'https://facebook.com/', 'https://facebook.com/travel', 'https://notgoogle-analytics.com/g']) assert.equal(classifyRequest(url), null, url);
  assert.deepEqual(classifyRequest('https://www.facebook.com/tr/?id=example'), { name: 'Meta Pixel', category: 'advertising' });
  assert.deepEqual(classifyRequest('https://GOOGLE-ANALYTICS.COM./g'), { name: 'Google Analytics', category: 'analytics' });
});

test('registrable hosts follow the specified approximation, including IPs', () => {
  for (const label of ['co', 'org', 'ac', 'gov', 'com', 'net']) assert.equal(registrableHost(`sub.example.${label}.uk`), `example.${label}.uk`);
  assert.equal(registrableHost('.WWW.EXAMPLE.COM.'), 'example.com');
  assert.equal(registrableHost('sub.example.school.uk'), 'school.uk');
  assert.equal(registrableHost('sub.example.co.com'), 'co.com');
  assert.equal(registrableHost('127.0.0.1'), '127.0.0.1');
  assert.equal(registrableHost('[::1]'), '[::1]');
  assert.equal(registrableHost('localhost'), 'localhost');
  assert.equal(isThirdParty('cdn.example.co.uk', 'www.example.co.uk'), false);
  assert.equal(isThirdParty('example.co.uk', 'other.co.uk'), true);
  assert.equal(isThirdParty('cdn.example.com', 'www.example.com'), false);
  assert.equal(isThirdParty('example.com', 'example.net'), true);
  assert.equal(isThirdParty('127.0.0.1', '127.0.0.2'), true);
});

test('results implement every severity and precedence rule', () => {
  const result = (cookies = [], trackers = [], error = null) => calculateResult({ cookies, trackers, error });
  assert.equal(result(), 'PASS');
  for (const category of ['necessary', 'consent', 'functional', 'unclassified']) assert.equal(result([{ category, thirdParty: false }]), 'PASS');
  for (const category of ['necessary', 'consent', 'functional']) assert.equal(result([{ category, thirdParty: true }]), 'PASS');
  assert.equal(result([{ category: 'unclassified', thirdParty: true }]), 'WARN');
  assert.equal(result([], [{ category: 'tag-manager' }]), 'WARN');
  assert.equal(result([], [{ category: 'cookieless-analytics' }]), 'PASS');
  for (const category of ['analytics', 'advertising']) {
    for (const thirdParty of [false, true]) assert.equal(result([{ category, thirdParty }]), 'FAIL');
    assert.equal(result([], [{ category }]), 'FAIL');
    assert.equal(result([{ category: 'unclassified', thirdParty: true }], [{ category }]), 'FAIL');
    assert.equal(result([{ category }], [], 'Navigation failed'), 'ERROR');
  }
});

test('tracker grouping counts requests across hosts and removes queries and fragments', () => {
  const grouped = groupTrackers([
    { url: 'https://www.google-analytics.com/g/collect?secret=example#fragment' },
    { url: 'https://analytics.google.com/other' },
    { url: 'https://example.com/' },
    { url: 'https://plausible.io/api/event' },
  ]);
  assert.deepEqual(grouped, [
    { name: 'Google Analytics', category: 'analytics', count: 2, firstUrl: 'www.google-analytics.com/g/collect' },
    { name: 'Plausible', category: 'cookieless-analytics', count: 1, firstUrl: 'plausible.io/api/event' },
  ]);
});
