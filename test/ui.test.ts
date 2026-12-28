import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';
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
