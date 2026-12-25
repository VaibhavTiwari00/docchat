/**
 * Screenshots of DocChat's main states, for design review (restyle brief, Steps 0 and 5).
 *
 *   npm run shots -- before                  every state into docs/design/before/
 *   npm run shots -- after                   every state into docs/design/after/
 *   npm run shots -- after streaming error   only the states named
 *
 * Vite starts in mock mode (.env.mock sets VITE_USE_MOCK=true), so the fake API in
 * src/api/mock/mockFetch.ts answers inside the browser and no backend is needed. Playwright
 * drives the installed Microsoft Edge (channel "msedge"), so there is no browser download.
 * Each state runs in a fresh browser context (empty sessionStorage and localStorage) and is
 * shot at 1440x900 (desktop) and 390x844 (mobile, touch) as <state>-<viewport>.png.
 *
 * Every state is one small function in STATES. The steps find elements by role, label and
 * visible text; the strings that depend on the UI copy are kept together in UI.
 */
import { mkdir } from 'node:fs/promises';
import { createServer as createNetServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
};

/** Copy the steps look for. Where the restyle renames something, both names match. */
const UI = {
  processing: /reading your document/i,
  questionBox: /question/i,
  ask: 'Ask',
  retry: /^(retry|try again)$/i,
  modeButton: /answer mode/i,
  agentMode: 'Agent',
  disclosure: /^how (i got this|this was answered)$/i,
};

/** The mock reads only a file's name and type, and gives every PDF 12 pages. */
const FILE_NAME = 'nimbus-employee-handbook.pdf';

/**
 * The mock answers from a fictional handbook by keyword, and whole-word magic words steer
 * it: "slow" streams about six times slower, "fail" ends the answer with an error event
 * halfway, and a number in an agent question adds a calculate step.
 */
const QUESTIONS = {
  answered: 'How do leave, core hours and hotel claims work?',
  streaming: 'How do leave, core hours and hotel claims work, and are claims slow to pay?',
  agent: 'How much would 3 nights in a metro hotel cost?',
  error: 'What happens if I fail to work the core hours?',
};

/** Long enough for processing (about 3.5 s in the mock) or a whole slow answer. */
const LONG_WAIT = { timeout: 20_000 };

const visible = (locator) => locator.filter({ visible: true }).first();
const questionBox = (page) => visible(page.getByRole('textbox', { name: UI.questionBox }));
const disclosure = (page) => visible(page.getByText(UI.disclosure));

async function openApp(page) {
  await page.goto('/');
  await visible(page.getByRole('heading', { level: 1 })).waitFor();
}

async function chooseFile(page) {
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: FILE_NAME, mimeType: 'application/pdf', buffer: blankPdf() });
}

/** Uploads the file and waits through processing until the chat is ready. */
async function openDocument(page) {
  await openApp(page);
  await chooseFile(page);
  await questionBox(page).waitFor(LONG_WAIT);
}

async function ask(page, question) {
  await questionBox(page).fill(question);
  await visible(page.getByRole('button', { name: UI.ask, exact: true })).click();
}

const STATES = {
  upload: openApp,

  async processing(page) {
    await openApp(page);
    await chooseFile(page);
    await visible(page.getByText(UI.processing)).waitFor();
  },

  'ready-empty': openDocument,

  async streaming(page) {
    await openDocument(page);
    await ask(page, QUESTIONS.streaming);
    // The first list item and its citation are in; two more items are still to come.
    await visible(page.getByRole('button', { name: /^Source 1, page \d+$/ })).waitFor(LONG_WAIT);
  },

  async answered(page) {
    await openDocument(page);
    await ask(page, QUESTIONS.answered);
    await disclosure(page).waitFor(LONG_WAIT);
    await visible(page.getByRole('button', { name: 'Source 2, page 7' })).click();
    // Only the source passage has this sentence; the answer paraphrases it.
    await visible(page.getByText('Every claim needs an itemised receipt')).waitFor();
  },

  async 'agent-steps'(page) {
    await openDocument(page);
    await visible(page.getByRole('button', { name: UI.modeButton })).click();
    await visible(page.getByRole('radio', { name: UI.agentMode })).click();
    await ask(page, QUESTIONS.agent);
    await disclosure(page).waitFor(LONG_WAIT);
    await disclosure(page).click();
    await visible(page.getByText(/^Calculated /)).waitFor();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  },

  async error(page) {
    await openDocument(page);
    await ask(page, QUESTIONS.error);
    await visible(page.getByRole('button', { name: UI.retry })).waitFor(LONG_WAIT);
  },
};

/** Shot while text still streams in, so animations are left running. */
const LIVE_STATES = new Set(['streaming']);

/**
 * Ends finite animations (such as an entrance) and resets endless ones (such as a loading
 * loop), then lets two frames paint. screenshot({ animations: 'disabled' }) does the same,
 * but Edge can capture a frame painted before that took effect.
 */
async function stillFrame(page) {
  await page.evaluate(async () => {
    for (const animation of document.getAnimations()) {
      if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
      else animation.cancel();
    }
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

/** A valid blank one-page PDF, made here so the script needs no fixture file. */
function blankPdf() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  const entries = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries.join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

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

const firstLines = (error, n = 4) =>
  String(error instanceof Error ? error.message : error)
    .split('\n')
    .slice(0, n)
    .join('\n    ');

async function launchEdge() {
  try {
    return await chromium.launch({ channel: 'msedge' });
  } catch (error) {
    console.error(
      'Could not start Microsoft Edge through Playwright (channel "msedge").\n' +
        'Install Edge, or run "npx playwright install chromium" and remove the channel\n' +
        'option from launchEdge() in scripts/screenshots.mjs.\n' +
        `    ${firstLines(error)}`,
    );
    return null;
  }
}

async function shoot(browser, baseURL, outDir, state, viewport) {
  const file = `${state}-${viewport}.png`;
  const context = await browser.newContext({ baseURL, ...VIEWPORTS[viewport] });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  try {
    await STATES[state](page);
    await page.mouse.move(0, 0); // No hover styles left over from the last click.
    const live = LIVE_STATES.has(state);
    if (!live) await stillFrame(page);
    await page.screenshot({
      path: path.join(outDir, file),
      animations: live ? 'allow' : 'disabled',
    });
    console.log(`  saved   ${file}`);
    return true;
  } catch (error) {
    console.error(`  FAILED  ${file}\n    ${firstLines(error)}`);
    return false;
  } finally {
    for (const message of pageErrors) console.error(`    page error: ${message}`);
    await context.close();
  }
}

async function main() {
  const [label, ...picked] = process.argv.slice(2);
  const unknown = picked.filter((name) => !Object.hasOwn(STATES, name));
  if (!label || !/^[\w-]+$/.test(label) || unknown.length > 0) {
    console.error(
      'Usage: npm run shots -- <label> [state ...]   (label "before" or "after")\n' +
        `States: ${Object.keys(STATES).join(', ')}` +
        (unknown.length > 0 ? `\nUnknown: ${unknown.join(', ')}` : ''),
    );
    return 1;
  }
  const states = picked.length > 0 ? picked : Object.keys(STATES);
  const outDir = path.join(WEB, 'docs', 'design', label);
  await mkdir(outDir, { recursive: true });

  const browser = await launchEdge();
  if (!browser) return 1;
  const server = await createServer({
    root: WEB,
    mode: 'mock',
    logLevel: 'warn',
    clearScreen: false,
    // No live reload: an edit made while the script runs must not reload a page mid-state.
    server: { host: '127.0.0.1', port: await freePort(), strictPort: false, hmr: false },
  });

  try {
    await server.listen();
    const baseURL = server.resolvedUrls?.local[0];
    if (!baseURL) throw new Error('Vite did not report a local URL');
    console.log(`Mock app at ${baseURL}, saving to ${path.relative(WEB, outDir)}`);

    // One throwaway visit first, so Vite has compiled the app before any timed step runs.
    const warmUp = await browser.newContext({ baseURL });
    await openApp(await warmUp.newPage());
    await warmUp.close();

    let failed = 0;
    for (const state of states) {
      for (const viewport of Object.keys(VIEWPORTS)) {
        if (!(await shoot(browser, baseURL, outDir, state, viewport))) failed += 1;
      }
    }
    const total = states.length * Object.keys(VIEWPORTS).length;
    console.log(failed ? `${failed} of ${total} screenshots failed` : `${total} screenshots saved`);
    return failed ? 1 : 0;
  } finally {
    await browser.close();
    await server.close();
  }
}

process.exitCode = await main();
