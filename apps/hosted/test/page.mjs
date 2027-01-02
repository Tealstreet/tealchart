/** Opens the built page in a browser and uses it. A deploy needs this to pass. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { FakeExchange } from './fake-exchange.mjs';
import { serveDist } from './serve.mjs';

const SCREENSHOTS = fileURLToPath(new URL('./screenshots/', import.meta.url));
const SIZES = {
  desktop: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
};
const LINE_COLOR = [245, 197, 66];
/** The name alone also shows when the calculation failed. */
const CALCULATED_RSI = /Relative Strength Index 14 \d+\.\d+/;
const WAIT = 15_000;

async function waitUntil(what, check) {
  const end = Date.now() + WAIT;
  for (;;) {
    if (await check()) return;
    if (Date.now() > end) assert.fail(`Waited ${WAIT / 1_000} seconds in vain until ${what}.`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** How many dots on the screen have about this color. Counted in a page of its own, as the app allows no such code. */
async function countDots(page, counter, [red, green, blue]) {
  const picture = (await page.screenshot()).toString('base64');
  return counter.evaluate(
    async ({ picture, red, green, blue }) => {
      const bytes = Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4)
        if (Math.abs(data[i] - red) + Math.abs(data[i + 1] - green) + Math.abs(data[i + 2] - blue) < 150) count++;
      return count;
    },
    { picture, red, green, blue },
  );
}

async function usePage(browser, url, size) {
  const exchange = new FakeExchange();
  const context = await browser.newContext({ ...SIZES[size], colorScheme: 'dark' });
  await exchange.install(context);
  const counter = await (await browser.newContext()).newPage();
  const page = await context.newPage();
  const problems = [];
  page.on('console', (message) => {
    // The browser itself reports each request that fails while the test breaks something.
    if (['error', 'warning'].includes(message.type()) && !exchange.isDown && !exchange.brokenVenue) problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.stack ?? error.message));

  const chartText = async () => (await page.locator('#chart').innerText()).replace(/\s+/g, ' ');
  const shows = (expected) =>
    waitUntil(`the chart shows ${expected}`, async () => {
      const text = await chartText();
      return expected instanceof RegExp ? expected.test(text) : text.includes(expected);
    });
  const saved = (text) =>
    waitUntil(`the browser has saved ${text}`, () =>
      page.evaluate((text) => Object.values(localStorage).some((value) => value.includes(text)), text),
    );
  const isLive = () => page.locator('#status', { hasText: /^Live$/ }).waitFor({ timeout: WAIT });
  const step = async (name, action) => {
    await action();
    console.log(`${size}: ${name}`);
  };

  try {
    await step('candles appear', async () => {
      await page.goto(url);
      await isLive();
      await shows('50,000');
      await waitUntil('candles are drawn', async () => (await countDots(page, counter, [14, 203, 129])) > 200);
    });

    await step('the newest candle follows the exchange', async () => {
      exchange.prices.BTC = 50_432;
      await shows('50,432');
    });

    await step('a lost connection shows, and what it missed is filled', async () => {
      await exchange.cut();
      await page.locator('#status', { hasText: 'Disconnected' }).waitFor({ timeout: WAIT });
      exchange.prices.BTC = 50_777;
      const before = exchange.requests.length;
      exchange.restore();
      await isLive();
      await shows('50,777');
      await waitUntil('the candles are loaded again', () =>
        exchange.requests.slice(before).some(({ type }) => type === 'candleSnapshot'),
      );
    });

    await step('another market and interval', async () => {
      await page.getByLabel('Change symbol').click();
      await page.getByLabel('Search markets').fill('hype');
      await page.locator('#market-list button', { hasText: 'HYPE/USDC' }).click();
      await shows('25.00');
      await page.locator('#chart').getByText('1m', { exact: true }).click();
      await shows('HYPE/USDC · 1m');
      await saved('"resolution":"1"');
      await waitUntil('its candles are loaded', () =>
        exchange.requests.some(({ req }) => req?.coin === '@1' && req.interval === '1m'),
      );
    });

    await step('a month is joined from its days', async () => {
      await page.getByLabel('Select interval').click();
      await page.getByText('1 month', { exact: true }).click();
      await shows('HYPE/USDC · 1M');
      exchange.prices['@1'] = 26;
      await shows('C 26.00');
      assert.ok(!exchange.requests.some(({ req }) => req?.interval === '1M'), 'The months of the exchange have 30 days.');
      exchange.prices['@1'] = 25;
      await page.locator('#chart').getByText('1m', { exact: true }).click();
      await shows('HYPE/USDC · 1m');
      await shows('C 25.00');
    });

    if (size === 'desktop') {
      await step('a drawing', async () => {
        assert.equal(await countDots(page, counter, LINE_COLOR), 0);
        await page.getByLabel('Lines drawing tools').click();
        await page.getByLabel('Trend line', { exact: true }).click();
        // The chart takes the tool with its next frame, and a click before that does not draw.
        await page.waitForTimeout(200);
        await page.mouse.click(400, 300);
        await page.mouse.move(700, 200, { steps: 4 });
        await page.mouse.click(700, 200);
        await waitUntil('the line is drawn', async () => (await countDots(page, counter, LINE_COLOR)) > 100);
        await saved('trendLine');
      });
      await step('an indicator, calculated in the worker', async () => {
        await page.getByRole('button', { name: 'Indicators' }).first().click();
        await page.locator('#chart').getByText('Relative Strength Index').click();
        await page.keyboard.press('Escape');
        await shows(CALCULATED_RSI);
        await saved('STD;RSI');
      });
    }

    await step('everything is still there after a reload', async () => {
      await page.reload();
      await isLive();
      await shows('HYPE/USDC · 1m');
      await shows('25.00');
      if (size !== 'desktop') return;
      await shows(CALCULATED_RSI);
      await waitUntil('the line is drawn', async () => (await countDots(page, counter, LINE_COLOR)) > 100);
    });

    await step('a venue that fails does not hide the other markets', async () => {
      exchange.brokenVenue = 'xyz';
      await page.getByLabel('Change symbol').click();
      await page.locator('#market-message', { hasText: 'xyz did not load' }).waitFor({ timeout: WAIT });
      assert.equal(await page.locator('#market-list li').count(), 3);
      await page.locator('#markets').getByText('Close').click();
      exchange.brokenVenue = undefined;
    });

    await step('a saved market that is gone makes way, and the connection comes back', async () => {
      const save = (market) =>
        page.evaluate((market) => {
          const saved = JSON.parse(localStorage['tealchart:settings']);
          localStorage['tealchart:settings'] = JSON.stringify({ ...saved, market: { ...saved.market, ...market } });
        }, market);
      await save({ id: 'GONE', symbol: 'GONE', name: 'GONE' });
      await page.reload();
      await page.locator('#notice', { hasText: 'does not list GONE any more' }).waitFor({ timeout: WAIT });
      await isLive();
      await shows('BTC · 1m');
      await shows('C 50,777');
    });

    await step('the scale follows a price that has moved far', async () => {
      await page.evaluate(() => {
        const saved = JSON.parse(localStorage['tealchart:settings']);
        localStorage['tealchart:settings'] = JSON.stringify({ ...saved, market: { ...saved.market, priceDecimals: 3 } });
      });
      await page.reload();
      await shows('C 50,777.000');
      await waitUntil('the decimals are gone', async () => /C 50,777 /.test(await chartText()));
    });

    await step('light colors', async () => {
      await page.locator('#theme').click();
      await waitUntil('the page is light', async () => (await countDots(page, counter, [255, 255, 255])) > 100_000);
      await page.reload();
      await shows('50,777');
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    });

    assert.deepEqual(problems, [], 'The browser reported problems.');
  } catch (error) {
    console.error(`${size}: failed. The browser reported: ${JSON.stringify(problems, null, 2)}`);
    throw error;
  } finally {
    await page.screenshot({ path: `${SCREENSHOTS}${size}.png` });
    exchange.stop();
  }
}

await mkdir(SCREENSHOTS, { recursive: true });
const { url, stop } = await serveDist();
const browser = await chromium.launch();
const results = await Promise.allSettled(Object.keys(SIZES).map((size) => usePage(browser, url, size)));
await browser.close();
stop();
for (const { reason } of results) if (reason) console.error(reason);
process.exit(results.some(({ status }) => status === 'rejected') ? 1 : 0);
