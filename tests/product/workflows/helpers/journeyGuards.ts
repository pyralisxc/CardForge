import { expect, type Page } from '@playwright/test';

// Known noise that is not a product defect: blocked third-party/asset hosts in the
// sandboxed test browser and the Vercel feedback script that only exists on Preview.
const IGNORED = [/vercel\.live/i, /vercel-scripts\.com/i, /feedback\.js/i, /_vercel\//i, /Failed to load resource/i, /ERR_BLOCKED_BY_CLIENT/i, /ERR_NAME_NOT_RESOLVED/i];
const ignored = (text: string) => IGNORED.some((pattern) => pattern.test(text));

/** Collects console errors, uncaught page errors and failed network calls for a journey. */
export const watchJourney = (page: Page) => {
  const problems: string[] = [];
  const origin = new URL(process.env.CARDFORGE_E2E_BASE_URL || 'http://localhost:9002').origin;
  page.on('console', (message) => { if (message.type() === 'error' && !ignored(message.text())) problems.push(`console: ${message.text()}`); });
  page.on('pageerror', (error) => { if (!ignored(error.message)) problems.push(`pageerror: ${error.message}`); });
  page.on('requestfailed', (request) => {
    const detail = `${request.method()} ${request.url()} ${request.failure()?.errorText ?? ''}`;
    if (request.url().startsWith(origin) && !ignored(detail) && !/net::ERR_ABORTED/.test(detail)) problems.push(`requestfailed: ${detail}`);
  });
  page.on('response', (response) => {
    const url = response.url();
    if (url.startsWith(origin) && response.status() >= 400 && !ignored(url)) problems.push(`http ${response.status()}: ${response.request().method()} ${url}`);
  });
  return { assertClean: () => expect(problems, 'console/page errors and failed network calls').toEqual([]) };
};

/** Hard guard: the page must never scroll sideways. */
export const expectNoHorizontalOverflow = async (page: Page, where: string) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth, `horizontal overflow at ${where}`).toBeLessThanOrEqual(clientWidth);
};
