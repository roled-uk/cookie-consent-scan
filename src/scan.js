import { chromium } from 'playwright';
import { classifyCookie, calculateResult, groupTrackers, isThirdParty } from './classify.js';

export class BrowserStartError extends Error {
  constructor() {
    super('Chromium could not start. Run npx playwright install chromium and try again.');
  }
}

export async function scanPage(browser, url, options = {}) {
  const result = {
    url,
    finalUrl: url,
    status: null,
    result: 'ERROR',
    cookies: [],
    trackers: [],
    storage: { local: [], session: [] },
    error: null,
  };
  let context;
  const requests = [];
  try {
    context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      locale: 'en-GB',
      ...(options.userAgent ? { userAgent: options.userAgent } : {}),
    });
    context.on('request', request => requests.push({
      url: request.url(),
      resourceType: request.resourceType(),
      thirdParty: isThirdParty(new URL(request.url()).hostname, new URL(url).hostname),
    }));
    if (options.setupContext) await options.setupContext(context);
    const page = await context.newPage();
    page.on('response', response => {
      const request = response.request();
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        result.status = response.status();
      }
    });
    try {
      await page.goto(url, {
        waitUntil: 'load',
        timeout: options.timeout ?? 30000,
      });
      await page.waitForTimeout(options.wait ?? 5000);
      result.storage = await page.evaluate(() => {
        const keys = storage => {
          try {
            return Object.keys(window[storage]).sort();
          } catch {
            // Sandboxed documents and browser policies can disable storage.
            return [];
          }
        };
        return { local: keys('localStorage'), session: keys('sessionStorage') };
      });
    } finally {
      result.finalUrl = page.url();
    }
    const pageHost = new URL(result.finalUrl).hostname;
    result.cookies = (await context.cookies()).map(cookie => ({
      name: cookie.name,
      domain: cookie.domain,
      path: cookie.path,
      expires: cookie.expires,
      secure: cookie.secure,
      httpOnly: cookie.httpOnly,
      sameSite: cookie.sameSite,
      category: classifyCookie(cookie),
      thirdParty: isThirdParty(cookie.domain, pageHost),
    }));
  } catch (error) {
    result.error = error.message;
  } finally {
    if (context) {
      try {
        await context.close();
      } catch (error) {
        result.error ??= error.message;
      }
    }
  }
  // Resolve party against the destination, including requests made during redirects.
  const pageHost = new URL(result.finalUrl).hostname;
  for (const request of requests) {
    request.thirdParty = isThirdParty(new URL(request.url).hostname, pageHost);
  }
  result.trackers = groupTrackers(requests);
  result.result = calculateResult(result);
  return result;
}

export async function scanUrls(urls, options = {}) {
  let browser = options.browser;
  if (!browser) {
    try { browser = await chromium.launch({ headless: true }); }
    catch {
      throw new BrowserStartError();
    }
  }
  const scannedAt = new Date().toISOString();
  const results = [];
  try {
    for (const url of urls) {
      results.push(await scanPage(browser, url, options));
    }
  } finally {
    if (!options.browser) await browser.close();
  }
  const summary = { pass: 0, warn: 0, fail: 0, error: 0 };
  for (const result of results) summary[result.result.toLowerCase()]++;
  return { scannedAt, results, summary };
}
