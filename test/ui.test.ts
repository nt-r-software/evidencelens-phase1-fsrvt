import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';
import { sourceConfig } from '../src/server/sources.ts';
import { fakeWallet } from './fake-wallet.ts';
import { startApp } from './helpers.ts';

// Real Chromium, real SDK bundle and real server. The wallet, where present, is a test double.
let browser: Browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser.close());

async function open(wallet?: 'approve' | 'decline' | 'fail', viewport = { width: 1280, height: 900 }) {
  const app = await startApp();
  const page = await browser.newPage({ viewport });
  const external: string[] = [];
  page.on('request', (request) => { if (!request.url().startsWith(app.url)) external.push(request.url()); });
  if (wallet) await page.addInitScript(fakeWallet, wallet);
  await page.goto(app.url);
  return { page, external, close: async () => { await page.close(); await app.close(); } };
}
const text = (page: Page, selector: string) => page.locator(selector).innerText();
const waitFor = (page: Page, selector: string, pattern: RegExp) => page.locator(selector).filter({ hasText: pattern }).waitFor();

test('no wallet: demo works, asking does not, and nothing leaves the origin', async (t) => {
  const { page, external, close } = await open();
  t.after(close);
  await waitFor(page, '#status', /No AI Wallet/);
  await page.check('#consent');
  assert.ok(await page.isDisabled('#ask'));
  await page.check('#fake');
  await page.click('#demo');
  await waitFor(page, '#check', /EV-999 not found/);
  assert.match(await text(page, '#mode'), /not an AI/);
  assert.equal(await page.locator('#sources li').count(), 6);
  assert.match(await text(page, '.cite.bad'), /EV-999.*not retrieved/);
  await waitFor(page, '#server-count', /7 of 30/);
  assert.match(await text(page, '#tokens'), /no model was called/);
  assert.deepEqual(external, []);
});

test('no evidence: the demo says so', async (t) => {
  const { page, close } = await open();
  t.after(close);
  await page.click('[data-question="Kubernetes certificate expiry"]');
  await page.click('#demo');
  await waitFor(page, '#answer', /No evidence found/);
  assert.match(await text(page, '#sources'), /No source was retrieved/);
});

test('declined connection', async (t) => {
  const { page, close } = await open('decline');
  t.after(close);
  await page.click('#connect');
  await waitFor(page, '#status', /You declined/);
  assert.ok(await page.isDisabled('#ask'));
});

test('connected (test double): consent is required per question, tokens are shown apart', async (t) => {
  const { page, external, close } = await open('approve');
  t.after(close);
  await page.click('#connect');
  await waitFor(page, '#status', /Connected through AI Wallet/);
  assert.ok(await page.isDisabled('#ask'));
  await page.check('#consent');
  await page.click('#ask');
  await waitFor(page, '#check', /EV-999 not found/);
  assert.equal(await page.isChecked('#consent'), false);
  assert.match(await text(page, '#tokens'), /22 input, 14 output/);
  await waitFor(page, '#server-count', /1 of 30/);
  assert.deepEqual(external, []);
});

test('provider failure is shown', async (t) => {
  const { page, close } = await open('fail');
  t.after(close);
  await page.click('#connect');
  await waitFor(page, '#status', /Connected/);
  await page.check('#consent');
  await page.click('#ask');
  await waitFor(page, '#error', /provider_down/);
});

test('mobile width: no horizontal scroll', async (t) => {
  const { page, close } = await open(undefined, { width: 360, height: 740 });
  t.after(close);
  await page.check('#fake');
  await page.click('#demo');
  await waitFor(page, '#check', /not found/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0);
});

const order = (page: Page) => page.locator('#board > [data-panel]:visible').evaluateAll((nodes) => nodes.map((n) => (n as HTMLElement).dataset.panel));
const box = (page: Page, id: string) => page.locator(`[data-panel="${id}"]`).boundingBox().then((b) => b!);

test('board: move, drag, resize, remove, persist and restore', async (t) => {
  const { page, external, close } = await open();
  t.after(close);
  const initial = await order(page);
  await page.click('[aria-label="Move later: Correlated timeline"]');
  assert.equal((await order(page))[1], 'timeline');
  const title = await page.locator('[data-panel="logs"] h2').boundingBox();
  const target = await box(page, 'metrics');
  await page.mouse.move(title!.x + 10, title!.y + 5);
  await page.mouse.down();
  await page.mouse.move(target.x + 40, target.y + 60, { steps: 8 });
  await page.mouse.up();
  assert.ok((await order(page)).indexOf('logs') < 2);
  const before = await box(page, 'logs');
  const grip = await page.locator('[data-panel="logs"] .resize').boundingBox();
  await page.mouse.move(grip!.x + 8, grip!.y + 8);
  await page.mouse.down();
  await page.mouse.move(grip!.x + 250, grip!.y + 110, { steps: 8 });
  await page.mouse.up();
  const resized = await box(page, 'logs');
  assert.ok(resized.width > before.width && resized.height > before.height);
  await page.click('[aria-label="Remove: Traces (Tempo)"]');
  await page.reload();
  await page.locator('#add-panel:enabled').waitFor();
  assert.ok(!(await order(page)).includes('traces'));
  assert.equal((await box(page, 'logs')).height, resized.height);
  await page.selectOption('#add-panel', 'traces');
  assert.ok((await order(page)).includes('traces'));
  await page.click('#restore');
  assert.deepEqual(await order(page), initial);
  assert.deepEqual(external, []);
});

test('filters and trace correlation on the board', async (t) => {
  const { page, external, close } = await open();
  t.after(close);
  await waitFor(page, '#data-mode', /DEMO DATA/);
  await waitFor(page, '#timeline', /Release 14-2/);
  await page.locator('#timeline .trace-link').first().click();
  await waitFor(page, '#metrics', /cannot be filtered by trace/);
  assert.equal((await page.inputValue('#trace-id')).length, 32);
  assert.equal(await page.locator('#timeline li', { hasText: 'Release 14-2' }).count(), 0);
  await page.fill('#trace-id', '');
  await page.selectOption('#service', 'payment-gateway');
  await page.click('#filters button[type="submit"]');
  await waitFor(page, '#logs', /provider call slow/);
  assert.doesNotMatch(await text(page, '#logs'), /pool/);
  await page.fill('#trace-id', 'nothex');
  await page.click('#filters button[type="submit"]');
  await waitFor(page, '#filter-error', /16 or 32 hex/);
  assert.deepEqual(external, []);
});

test('a failing source is shown on its own panel', async (t) => {
  const dead = 'http://127.0.0.1:9'; // nothing listens here
  const app = await startApp({ sources: sourceConfig({ LOKI_URL: dead }) });
  const page = await browser.newPage();
  t.after(async () => { await page.close(); await app.close(); });
  await page.goto(app.url);
  await waitFor(page, '#logs-state', /Source error/);
  await waitFor(page, '#metrics-state', /Not configured/);
  assert.doesNotMatch(await text(page, '#data-mode'), /DEMO/);
});
