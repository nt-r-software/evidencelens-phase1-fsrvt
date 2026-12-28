import { chromium } from 'playwright';
import { startApp } from '../test/helpers.ts';

// Demo mode only, in a browser with no wallet.
const app = await startApp();
const browser = await chromium.launch();
for (const [name, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]] as const) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: name === 'desktop' ? 1 : 2 });
  await page.goto(app.url);
  await page.locator('#status', { hasText: 'No AI Wallet' }).waitFor();
  await page.check('#fake');
  await page.click('#demo');
  await page.locator('#check', { hasText: 'not found' }).waitFor();
  await page.locator('#server-count', { hasText: 'of' }).waitFor();
  await page.locator('#data-mode', { hasText: 'DEMO' }).waitFor();
  await page.screenshot({ path: `docs/screenshots/${name}.png`, fullPage: true });
  await page.close();
}
await browser.close();
await app.close();
