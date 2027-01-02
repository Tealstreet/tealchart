/** Opens the built page in a browser and uses it. A deploy needs this to pass. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { FakeBinance } from './fake-binance.mjs';
import { FakeBitget } from './fake-bitget.mjs';
import { FakeExchange } from './fake-exchange.mjs';
import { FakeOkx } from './fake-okx.mjs';
import { serveDist } from './serve.mjs';

const SCREENSHOTS = fileURLToPath(new URL('./screenshots/', import.meta.url));
const SIZES = {
  desktop: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
};
const LINE_COLOR = [245, 197, 66];
/** The name alone also shows when the calculation failed. */
const CALCULATED_RSI = /Relative Strength Index 14 \d+/;
const WAIT = 15_000;
const AT_ONCE = 5;
const PART_NAMES = ['front', 'live', 'kept', 'links', 'several', 'gone', 'exchanges', 'indicators', 'markets', 'looks'];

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

async function usePage(browser, site, size, part) {
  const url = `${site}chart`;
  const exchange = new FakeExchange();
  const context = await browser.newContext({ ...SIZES[size], colorScheme: 'dark' });
  await exchange.install(context);
  const okx = new FakeOkx();
  await okx.install(context);
  const bitget = new FakeBitget();
  await bitget.install(context);
  const binance = new FakeBinance();
  await binance.install(context);
  const counter = await (await browser.newContext()).newPage();
  const page = await context.newPage();
  const problems = [];
  let dotsWithoutLine = 0;
  page.on('console', (message) => {
    // The browser itself reports each request that fails while the test breaks something.
    if (['error', 'warning'].includes(message.type()) && !exchange.isDown && !exchange.brokenVenue && !okx.isRefusing)
      problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.stack ?? error.message));

  const chartText = async () => (await page.locator('#charts').innerText()).replace(/\s+/g, ' ');
  const shows = (expected) =>
    waitUntil(`the chart shows ${expected}`, async () => {
      const text = await chartText();
      return expected instanceof RegExp ? expected.test(text) : text.includes(expected);
    });
  const saved = (text) =>
    waitUntil(`the browser has saved ${text}`, () =>
      page.evaluate((text) => Object.values(localStorage).some((value) => value.includes(text)), text),
    );
  const isLive = () => page.locator('#status', { hasText: /^Live$/ }).waitFor({ state: 'attached', timeout: WAIT });
  const chooseInterval = async (name) => {
    await page.getByLabel('Select interval').click();
    await page.getByText(name, { exact: true }).click();
  };
  const step = async (name, action) => {
    await action();
    console.log(`${size}, ${part}: ${name}`);
  };

  /** Independent of each other, so that they can run side by side and in any order. */
  const PARTS = {
    /** The front page, and the way to the chart. */
    async front() {
      await step('the front page has its text without scripts, and live prices with them', async () => {
        const plain = await browser.newContext({ javaScriptEnabled: false });
        const text = await plain.newPage();
        await text.goto(site);
        assert.match(await text.locator('main').innerText(), /Live charts for crypto markets[^]*Open source/);
        await plain.close();
        await page.goto(site);
        await page
          .locator('#front-markets tbody tr', { hasText: 'BTC' })
          .filter({ hasText: '50,000' })
          .waitFor({ timeout: WAIT });
        exchange.prices.BTC = 50_001;
        await page.locator('#front-price', { hasText: '50,001' }).waitFor({ timeout: WAIT });
        await waitUntil('the chart is drawn', async () => (await countDots(page, counter, [14, 203, 129])) > 200);
        assert.equal(exchange.connections, 1);
        exchange.prices.BTC = 50_000;
      });

      await step('an unknown address says so', async () => {
        const answer = await page.request.get(`${site}nothing`);
        assert.equal(answer.status(), 404);
        assert.match(await answer.text(), /There is no such page/);
      });

      await step('candles appear', async () => {
        await page.goto(site);
        await page.getByRole('link', { name: 'Open the chart', exact: true }).click();
        await page.waitForURL(/\/chart\?market=BTC/);
        await isLive();
        await shows('50,000');
        await waitUntil('candles are drawn', async () => (await countDots(page, counter, [14, 203, 129])) > 200);
      });
    },
    /** Candles as they come, a lost connection, and another market. */
    async live() {
      await page.goto(url);
      await shows('50,000');
      await step('the newest candle follows the exchange', async () => {
        exchange.prices.BTC = 50_432;
        await shows('50,432');
        await waitUntil('the title has the price', async () => (await page.title()) === 'BTC 50,432 · Tealchart');
      });

      await step('a lost connection shows, and what it missed is filled', async () => {
        await exchange.cut();
        await page.locator('#status', { hasText: 'old prices' }).waitFor({ timeout: WAIT });
        await waitUntil('the chart is dimmed', () =>
          page
            .locator('#charts section')
            .first()
            .evaluate((chart) => Number(getComputedStyle(chart).opacity) < 0.5),
        );
        assert.equal(await page.title(), 'BTC · Tealchart', 'The title must not show an old price.');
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
        await page.locator('#market-list button', { hasText: 'HYPE/USDC' }).waitFor();
        await page.getByLabel('Search markets').fill('');
        await page.getByLabel('Who runs the market').selectOption('xyz on Hyperliquid');
        assert.deepEqual(
          await page
            .locator('#market-list li')
            .allInnerTexts()
            .then((rows) => rows.length),
          1,
        );
        await page.getByLabel('Who runs the market').selectOption('Hyperliquid');
        await page.getByLabel('Search markets').fill('h');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        assert.match(await page.locator('#market-list button:focus').innerText(), /^ETH/);
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('Enter');
        await shows('25.00');
        await chooseInterval('1 minute');
        await shows('HYPE/USDC · 1m');
        await saved('"resolution":"1"');
        await waitUntil('its candles are loaded', () =>
          exchange.requests.some(({ req }) => req?.coin === '@1' && req.interval === '1m'),
        );
      });

      await step('a month is joined from its days', async () => {
        await chooseInterval('1 month');
        await shows('HYPE/USDC · 1M');
        exchange.prices['@1'] = 26;
        await shows('C 26.00');
        assert.ok(
          !exchange.requests.some(({ req }) => req?.interval === '1M'),
          'The months of the exchange have 30 days.',
        );
        exchange.prices['@1'] = 25;
        await chooseInterval('1 minute');
        await shows('HYPE/USDC · 1m');
        await shows('C 25.00');
      });
    },
    /** What somebody makes is still there later. */
    async kept() {
      await page.goto(`${url}?market=HYPE/USDC&interval=1m`);
      await shows('HYPE/USDC · 1m');
      await shows('C 25.00');
      if (size === 'desktop') {
        await step('a drawing', async () => {
          // The edges of letters can have such colors too, depending on the system.
          dotsWithoutLine = await countDots(page, counter, LINE_COLOR);
          await page.getByLabel('Lines drawing tools').click();
          await page.getByLabel('Trend line', { exact: true }).click();
          // The chart takes the tool with its next frame, and a click before that does not draw.
          await page.waitForTimeout(200);
          await page.mouse.click(400, 300);
          await page.mouse.move(700, 200, { steps: 4 });
          await page.mouse.click(700, 200);
          await waitUntil(
            'the line is drawn',
            async () => (await countDots(page, counter, LINE_COLOR)) > dotsWithoutLine + 100,
          );
          await saved('trendLine');
        });
        await step('an indicator, calculated in the worker', async () => {
          await page.getByRole('button', { name: 'Indicators' }).first().click();
          await page.locator('#charts').getByText('Relative Strength Index').click();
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
        await waitUntil(
          'the line is drawn',
          async () => (await countDots(page, counter, LINE_COLOR)) > dotsWithoutLine + 100,
        );
      });

      if (size === 'desktop') {
        await step('two tabs draw on one market, and both drawings stay', async () => {
          const other = await context.newPage();
          await other.goto(url);
          await waitUntil(
            'the other tab shows the line',
            async () => (await countDots(other, counter, LINE_COLOR)) > dotsWithoutLine + 100,
          );
          for (const [tab, y] of [
            [page, 120],
            [other, 180],
          ]) {
            await tab.bringToFront();
            await tab.getByLabel('Lines drawing tools').click();
            await tab.getByLabel('Horizontal line', { exact: true }).click();
            await tab.waitForTimeout(200);
            await tab.mouse.click(500, y);
            await tab.waitForTimeout(1_500);
          }
          await other.close();
          const count = () =>
            page.evaluate(() =>
              Object.keys(localStorage)
                .filter((key) => key.includes('/drawings/'))
                .map((key) =>
                  JSON.parse(localStorage[key])
                    .value.map(({ kind }) => kind)
                    .join(),
                )
                .join(';'),
            );
          await waitUntil(
            'all three are stored',
            async () => (await count()).split('horizontalLine').length === 3 && (await count()).includes('trendLine'),
          );
        });
      }
    },
    async links() {
      await page.goto(`${url}?market=HYPE/USDC&interval=1m`);
      await shows('C 25.00');
      await step('a link opens its market and interval, not those of the last visit', async () => {
        assert.equal(new URL(page.url()).search, '?market=HYPE/USDC&interval=1m');
        await page.goto(`${url}?market=xyz.gold&interval=1h`);
        await shows('GOLD · 1h');
        await waitUntil('the title has the price', async () => (await page.title()) === 'GOLD 4,000.0 · Tealchart');
        // The layout of the last visit comes later than the chart.
        await page.waitForTimeout(1_000);
        await shows('GOLD · 1h');
        await page.goto(`${url}?market=NOPE`);
        await page.locator('#notice', { hasText: 'no market NOPE' }).waitFor({ timeout: WAIT });
        await page.goto(`${url}?market=HYPE/USDC&interval=1m`);
        await shows('HYPE/USDC · 1m');
        await shows('C 25.00');
      });

      await step('a page opened while the exchange is away recovers by itself', async () => {
        await exchange.cut();
        await page.reload();
        await shows('Retry');
        exchange.restore();
        await isLive();
        await shows('C 25.00');
      });
    },
    async several() {
      await step('four charts, over one connection', async () => {
        await page.goto(
          `${url}?market=BTC&interval=1h&market=ETH&interval=1m&market=xyz.GOLD&interval=1h&market=HYPE/USDC&interval=1d`,
        );
        if (size === 'phone') {
          await shows('BTC · 1h');
          assert.equal(await page.locator('#charts section').count(), 1);
          await page.getByRole('button', { name: 'ETH 1m' }).click();
        }
        await shows('ETH · 1m');
        await shows('C 2,500.0');
        if (size === 'desktop') {
          for (const text of ['BTC · 1h', 'GOLD · 1h', 'HYPE/USDC · 1D', 'C 4,000.0', 'C 25.00']) await shows(text);
          await page
            .locator('#charts section')
            .nth(1)
            .click({ position: { x: 300, y: 150 } });
        }
        await waitUntil(
          'the title is that of the chart in use',
          async () => (await page.title()) === 'ETH 2,500.0 · Tealchart',
        );
        assert.equal(exchange.connections, 1);
        await page.reload();
        await shows('ETH · 1m');
        await page.locator('#count').selectOption('1');
        await waitUntil('one chart is left', async () => (await page.locator('#charts section').count()) === 1);
        assert.equal(new URL(page.url()).searchParams.getAll('market').join(), 'BTC');
      });
    },
    /** Markets and venues that are not there any more. */
    async gone() {
      exchange.prices.BTC = 50_777;
      await page.goto(`${url}?market=BTC&interval=1m`);
      await shows('C 50,777');
      await step('a venue that fails does not hide the other markets', async () => {
        exchange.brokenVenue = 'xyz';
        await page.getByLabel('Change symbol').click();
        await page.locator('#market-message', { hasText: 'xyz did not load' }).waitFor({ timeout: WAIT });
        assert.equal(await page.locator('#market-list li').count(), 3);
        await page.locator('#markets').getByText('Close').click();
        exchange.brokenVenue = undefined;
      });

      await step('a saved market that is gone makes way, and the connection comes back', async () => {
        await page.goto(`${url}?market=BTC&interval=1m`);
        await shows('C 50,777');
        const save = (market) =>
          page.evaluate((market) => {
            const saved = JSON.parse(localStorage['tealchart:settings']);
            Object.assign(saved.value.views[0].market, market);
            localStorage['tealchart:settings'] = JSON.stringify(saved);
          }, market);
        await save({ id: 'GONE', symbol: 'GONE', name: 'GONE' });
        await page.goto(url);
        await page.locator('#notice', { hasText: 'does not list GONE any more' }).waitFor({ timeout: WAIT });
        await isLive();
        await shows('BTC · 1m');
        await shows('C 50,777');
      });

      await step('the scale follows a price that has moved far', async () => {
        await page.evaluate(() => {
          const saved = JSON.parse(localStorage['tealchart:settings']);
          saved.value.views[0].market.priceDecimals = 3;
          localStorage['tealchart:settings'] = JSON.stringify(saved);
        });
        await page.reload();
        await shows('C 50,777.000');
        await waitUntil('the decimals are gone', async () => /C 50,777 /.test(await chartText()));
      });
    },
    async exchanges() {
      exchange.prices.BTC = 50_777;
      await page.goto(`${url}?market=BTC&interval=1m`);
      await shows('C 50,777');
      await step('another exchange, and only once somebody opens it', async () => {
        assert.equal(okx.loads, 0);
        await page.getByLabel('Change symbol').click();
        await page.getByLabel('Who runs the market').selectOption('OKX');
        await page.locator('#market-list button', { hasText: 'BTC/USDT perp' }).click();
        await chooseInterval('1 hour');
        await shows('C 60,000.0');
        okx.price = 60_123.4;
        await shows('C 60,123.4');
        await isLive();
        assert.equal(new URL(page.url()).searchParams.get('market'), 'OKX:BTC-USDT-SWAP');
        await page.reload();
        await shows('C 60,123.4');
      });

      await step('spot and perpetual of Bitget are two markets', async () => {
        await page.goto(`${url}?market=BITGET:BTC-USDT-PERP&interval=1h`);
        await shows('BTC-USDT-PERP · 1h');
        await shows('C 70,000.0');
        bitget.price = 70_321.5;
        await shows('C 70,321.5');
        await page.goto(`${url}?market=bitget:btc-usdt&interval=1h`);
        await shows('BTC-USDT · 1h');
        await shows('C 70,321.50');
        await page.goto(`${url}?market=OKX:BTC-USDT-SWAP&interval=1h`);
        await shows('BTC-USDT-SWAP · 1h');
      });

      await step('the spot market of Binance', async () => {
        await page.goto(`${url}?market=BINANCE:BTC-USDT&interval=1h`);
        await shows('C 80,000.00');
        binance.price = 80_321.55;
        await shows('C 80,321.55');
        await page.goto(`${url}?market=OKX:BTC-USDT-SWAP&interval=1h`);
        await shows('BTC-USDT-SWAP · 1h');
      });

      await step('an exchange that refuses the visitor says so', async () => {
        okx.isRefusing = true;
        await page.reload();
        await page.locator('#notice', { hasText: 'OKX refuses your connection' }).waitFor({ timeout: WAIT });
        await page.goto(`${url}?market=BTC&interval=1m`);
        await shows('C 50,777');
        assert.ok(await page.locator('#notice').isHidden());
        okx.isRefusing = false;
      });
    },
    async indicators() {
      await step('an indicator goes from its page to the chart, once, and next to what is there', async () => {
        const plain = await browser.newContext({ javaScriptEnabled: false });
        const text = await plain.newPage();
        await text.goto(`${site}indicators`);
        assert.equal(await text.locator('.indicators li svg').count(), 27);
        await text.getByText('Relative Strength Index (RSI)').click();
        assert.match(await text.locator('main').innerText(), /How people read it[^]*overbought[^]*Length\s+14/);
        await plain.close();

        await page.goto(`${url}?add=rsi`);
        await shows(CALCULATED_RSI);
        await saved('STD;RSI');
        await page.goto(`${site}indicators/macd`);
        await page.getByRole('link', { name: 'Add to chart' }).click();
        const calculatedMacd = /MACD 12 · 26 · 9 -?\d+/;
        await shows(calculatedMacd);
        await saved('Moving Average Convergence/Divergence');
        await shows(CALCULATED_RSI);
        assert.ok(!page.url().includes('add='));
        await page.reload();
        await shows(calculatedMacd);
        await page.waitForTimeout(1_000);
        assert.equal((await chartText()).split(calculatedMacd).length, 2, 'A reload must not add it again.');
        await page.goto(`${url}?add=nothing`);
        await page.locator('#notice', { hasText: 'no indicator "nothing"' }).waitFor({ timeout: WAIT });
      });
    },
    async markets() {
      await step('the list of all markets', async () => {
        const row = (text) => page.locator('#all-markets tbody tr', { hasText: text });
        const count = (text) => page.locator('#found', { hasText: text }).waitFor({ timeout: WAIT });
        okx.price = 60_000;
        okx.changes.length = 0;
        await page.goto(`${site}markets`);
        await count('160 markets');
        assert.equal(await page.locator('#all-markets tbody tr').count(), 60);
        await page.locator('#about').scrollIntoViewIfNeeded();
        await waitUntil('more rows come', async () => (await page.locator('#all-markets tbody tr').count()) > 60);
        await page.getByLabel('Search markets').fill('btc');
        await count('7 markets');
        okx.price = 61_000;
        await row('BTC/USDT OKX, perp').filter({ hasText: '61,000.0' }).waitFor({ timeout: WAIT });
        exchange.prices.BTC = 51_234;
        await row('BTC Hyperliquid, perp').filter({ hasText: '51,234' }).waitFor({ timeout: WAIT });
        assert.ok(okx.changes.length < 12, `OKX got ${okx.changes.length} messages.`);
        await exchange.cut();
        await page
          .locator('#message', { hasText: 'Hyperliquid is offline, its prices are old.' })
          .waitFor({ timeout: WAIT });
        assert.equal(
          await page.locator('#all-markets tr[data-old]').count(),
          1,
          'Only the prices of Hyperliquid are old.',
        );
        exchange.restore();
        await waitUntil('no price is old', async () => (await page.locator('#all-markets tr[data-old]').count()) === 0);

        await page.getByLabel('Search markets').fill('');
        await page.getByLabel('Exchange').selectOption('Hyperliquid');
        await count('4 markets');
        await page.getByRole('button', { name: 'Market', exact: true }).click();
        assert.match(await page.locator('#all-markets tbody tr').first().innerText(), /^BTC/);
        await page.getByRole('button', { name: 'Market', exact: true }).click();
        assert.match(await page.locator('#all-markets tbody tr').first().innerText(), /^HYPE/);
        assert.equal(await page.locator('th[aria-sort]').getAttribute('aria-sort'), 'descending');

        await page.getByLabel('Exchange').selectOption('OKX');
        await page.getByLabel('Kind of market').selectOption('Perpetuals');
        await page.reload();
        await count('1 market');
        await row('BTC/USDT').click();
        await page.waitForURL(/\/chart\?market=OKX:BTC-USDT-SWAP/);
        await shows('BTC-USDT-SWAP · 1h');
      });
    },
    /** Other colors, and a strict browser. */
    async looks() {
      exchange.prices.BTC = 50_777;
      await page.goto(url);
      await shows('50,777');
      await step('light colors', async () => {
        await page.locator('#theme').click();
        await waitUntil('the page is light', async () => (await countDots(page, counter, [255, 255, 255])) > 100_000);
        await page.reload();
        await shows('50,777');
        assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
        await page.goto(site);
        assert.equal(
          await page.locator('html').getAttribute('data-theme'),
          'light',
          'The whole site has the same colors.',
        );
        await page.goto(url);
      });

      await step('a browser that forbids to keep anything still shows the chart', async () => {
        const strict = await browser.newContext({ ...SIZES[size], colorScheme: 'dark' });
        await exchange.install(strict);
        await strict.addInitScript(() => {
          const get = () => {
            throw new DOMException('The operation is insecure.', 'SecurityError');
          };
          Object.defineProperty(window, 'localStorage', { get, configurable: true });
        });
        const tab = await strict.newPage();
        tab.on('pageerror', (error) => problems.push(error.stack ?? error.message));
        await tab.goto(url);
        await tab.locator('#notice', { hasText: 'forbids' }).waitFor({ timeout: WAIT });
        await waitUntil('candles are drawn', async () => (await countDots(tab, counter, [14, 203, 129])) > 200);
        await strict.close();
      });
    },
  };

  try {
    await PARTS[part]();
    assert.deepEqual(problems, [], 'The browser reported problems.');
  } catch (error) {
    console.error(`${size}, ${part}: failed. The browser reported: ${JSON.stringify(problems, null, 2)}`);
    throw error;
  } finally {
    await page.screenshot({ path: `${SCREENSHOTS}${part}-${size}.png` });
    exchange.stop();
  }
}

await mkdir(SCREENSHOTS, { recursive: true });
const { url, stop } = await serveDist();
const browser = await chromium.launch();
/** Name parts to run only those: `yarn test:page markets links`. */
const chosen = process.argv.slice(2);
const parts = chosen.length ? chosen : PART_NAMES;
const waiting = parts.flatMap((part) => Object.keys(SIZES).map((size) => ({ part, size })));
const failures = [];
const work = async () => {
  for (let job = waiting.shift(); job; job = waiting.shift()) {
    await usePage(browser, url, job.size, job.part).catch((error) => failures.push(error));
  }
};
await Promise.all(Array.from({ length: AT_ONCE }, work));
await browser.close();
stop();
for (const failure of failures) console.error(failure);
process.exit(failures.length ? 1 : 0);
