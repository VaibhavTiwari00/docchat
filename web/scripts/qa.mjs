/**
 * Accessibility checks for the restyle (brief, Step 5): keyboard-only use, visible focus,
 * 200% zoom, 320px width and prefers-reduced-motion.
 *
 *   npm run qa            runs every check, saves evidence to docs/design/after/qa-*.png
 *
 * Like scripts/screenshots.mjs, it starts Vite in mock mode and drives the installed
 * Microsoft Edge through Playwright, so no backend and no browser download are needed.
 * Each check prints PASS or FAIL with the reason; the exit code is 1 if any check failed.
 */
import { mkdir } from 'node:fs/promises';
import { createServer as createNetServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(WEB, 'docs', 'design', 'after');
const QUESTION = 'How do leave, core hours and hotel claims work?';
const LONG_WAIT = { timeout: 20_000 };
const CITATION = /^Source \d+, page \d+$/;

const visible = (locator) => locator.filter({ visible: true }).first();
const questionBox = (page) => visible(page.getByRole('textbox', { name: /question|ask/i }));

async function upload(page) {
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'handbook.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await questionBox(page).waitFor(LONG_WAIT);
}

async function answered(page) {
  await page.goto('/');
  await upload(page);
  await questionBox(page).fill(QUESTION);
  await questionBox(page).press('Enter');
  await visible(page.getByRole('button', { name: CITATION })).waitFor(LONG_WAIT);
  // Let the stream finish, so the page is in its resting state.
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, LONG_WAIT);
}

/** True when the page scrolls sideways, which 320px and 200% zoom must never need. */
const overflowsX = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

/** Describes the focused element and whether it shows a focus outline of 2px or more. */
const focused = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const style = getComputedStyle(el);
    const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2;
    const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? '';
    return { tag: el.tagName.toLowerCase(), name, outline, chunk: el.dataset.chunkId ?? null };
  });

/** Animations that would actually move: running, with a duration above zero. */
const movingAnimations = (page) =>
  page.evaluate(
    () =>
      document
        .getAnimations()
        .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().duration > 0)
        .length,
  );

const CHECKS = {
  async 'keyboard and visible focus'(browser, baseURL) {
    const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto('/');
    // Reach "Choose a file" with Tab alone and open the file chooser with Enter.
    let stop = null;
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      stop = await focused(page);
      if (stop && /choose a file/i.test(stop.name)) break;
    }
    if (!stop || !/choose a file/i.test(stop.name)) return `Tab never reached "Choose a file"`;
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.keyboard.press('Enter'),
    ]);
    await chooser.setFiles({
      name: 'handbook.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('x'),
    });
    await questionBox(page).waitFor(LONG_WAIT);
    await questionBox(page).focus();
    await page.keyboard.type(QUESTION);
    await page.keyboard.press('Enter');
    await visible(page.getByRole('button', { name: CITATION })).waitFor(LONG_WAIT);
    await page.waitForFunction(
      () => !document.querySelector('[aria-busy="true"]'),
      null,
      LONG_WAIT,
    );
    // Walk the page with Tab: every stop must show its focus outline.
    await page.evaluate(() => document.querySelector('main')?.focus());
    const missing = [];
    let citation = null;
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const s = await focused(page);
      if (!s) continue;
      if (!s.outline) missing.push(`${s.tag} "${s.name}"`);
      if (!citation && /^Source \d+, page \d+$/.test(s.name)) {
        citation = s;
        break;
      }
    }
    if (missing.length) return `no visible focus on: ${missing.join('; ')}`;
    if (!citation) return 'Tab never reached a citation';
    // Focus alone previews the source; Enter moves focus to its card.
    const previewed = await page.locator('[data-chunk-id][aria-current="true"]').count();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    const after = await focused(page);
    await page.screenshot({ path: path.join(OUT, 'qa-keyboard-focus.png') });
    await context.close();
    if (previewed !== 1) return 'focusing a citation did not select its source card';
    if (!after?.chunk) return 'Enter on a citation did not move focus to its source card';
    return null;
  },

  async 'zoom 200%'(browser, baseURL) {
    // 1440x900 at 200% zoom lays out like a 720x450 viewport drawn at twice the pixels.
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 720, height: 450 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    await answered(page);
    const overflow = await overflowsX(page);
    await page.screenshot({ path: path.join(OUT, 'qa-zoom-200.png') });
    await context.close();
    return overflow ? 'the page scrolls sideways at 200% zoom' : null;
  },

  async 'width 320px'(browser, baseURL) {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 320, height: 640 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    await page.goto('/');
    await visible(page.getByRole('heading', { level: 1 })).waitFor();
    const uploadOverflow = await overflowsX(page);
    await page.screenshot({ path: path.join(OUT, 'qa-320-upload.png') });
    await answered(page);
    const chatOverflow = await overflowsX(page);
    await page.screenshot({ path: path.join(OUT, 'qa-320-answered.png') });
    await context.close();
    if (uploadOverflow) return 'the upload screen scrolls sideways at 320px';
    if (chatOverflow) return 'the chat screen scrolls sideways at 320px';
    return null;
  },

  async 'prefers-reduced-motion'(browser, baseURL) {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.goto('/');
    await page
      .locator('input[type="file"]')
      .setInputFiles({ name: 'handbook.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
    await visible(page.getByText(/reading your document/i)).waitFor();
    await page.waitForTimeout(400);
    const processing = await movingAnimations(page);
    await questionBox(page).waitFor(LONG_WAIT);
    await questionBox(page).fill(QUESTION);
    await questionBox(page).press('Enter');
    const cite = visible(page.getByRole('button', { name: CITATION }));
    await cite.waitFor(LONG_WAIT);
    await page.waitForFunction(
      () => !document.querySelector('[aria-busy="true"]'),
      null,
      LONG_WAIT,
    );
    await cite.click();
    await page.waitForTimeout(50);
    const pulse = await movingAnimations(page);
    await context.close();
    if (processing) return `${processing} animation(s) still run on the processing screen`;
    if (pulse) return `${pulse} animation(s) still run when a citation is selected`;
    return null;
  },
};

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createNetServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'msedge' });
  const server = await createServer({
    root: WEB,
    mode: 'mock',
    logLevel: 'warn',
    clearScreen: false,
    server: { host: '127.0.0.1', port: await freePort(), strictPort: false, hmr: false },
  });
  let failed = 0;
  try {
    await server.listen();
    const baseURL = server.resolvedUrls?.local[0];
    // A first visit compiles the app, so no check times out on Vite's first build.
    const warm = await browser.newContext({ baseURL });
    await (await warm.newPage()).goto('/');
    await warm.close();
    for (const [name, check] of Object.entries(CHECKS)) {
      let problem;
      try {
        problem = await check(browser, baseURL);
      } catch (error) {
        problem = String(error instanceof Error ? error.message : error).split('\n')[0];
      }
      if (problem) failed += 1;
      console.log(`${problem ? 'FAIL' : 'PASS'}  ${name}${problem ? `: ${problem}` : ''}`);
    }
  } finally {
    await browser.close();
    await server.close();
  }
  return failed ? 1 : 0;
}

process.exitCode = await main();
