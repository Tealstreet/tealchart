/** What somebody draws stays, also when the page goes away at once, in two tabs, and when an exchange does not answer. */
import assert from 'node:assert/strict';
import { FakeExchange } from './fake-exchange.mjs';

const WAIT = 15_000;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntil(what, check, ms = WAIT) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) assert.fail(`Waited ${ms / 1_000} seconds in vain until ${what}.`);
    await pause(100);
  }
}

/** Draws a horizontal line. It is there when this returns, and the chart saves it a second later. */
async function draw(page, y, chart = 0) {
  await page.bringToFront();
  const section = page.locator('#charts section').nth(chart);
  const { x, y: top, width } = await section.boundingBox();
  const lines = section.getByLabel('Lines drawing tools');
  if (!(await lines.isVisible())) await section.getByLabel(/drawing (toolbar|tools|rail)/i).first().click();
  await lines.click();
  await page.getByLabel('Horizontal line', { exact: true }).click();
  // The chart takes the tool with its next frame.
  await pause(200);
  await page.mouse.click(x + width / 2, top + y);
}

/** How many drawings are stored in all layouts together, and how many layouts. */
const stored = (page) =>
  page.evaluate(() => {
    const keys = Object.keys(localStorage).filter((key) => key.startsWith('tealchart:layout/'));
    const drawings = keys.filter((key) => key.includes('/drawings/'));
    return {
      layouts: keys.length - drawings.length,
      drawings: drawings.reduce((sum, key) => sum + JSON.parse(localStorage[key]).value.length, 0),
    };
  });

const CASES = {
  async 'a line stays when the page is loaded anew at once'({ open }) {
    const page = await open();
    await draw(page, 200);
    await page.reload();
    assert.deepEqual(await stored(page), { layouts: 1, drawings: 1 });
  },
  async 'a line stays when its chart is taken away at once'({ open, isPhone }) {
    const page = await open('?market=BTC&interval=1h&market=ETH&interval=1h');
    await draw(page, 250, isPhone ? 0 : 1);
    if (isPhone) await page.getByRole('button', { name: 'ETH 1h' }).click();
    else await page.locator('#count').selectOption('1');
    await waitUntil('the line is stored', async () => (await stored(page)).drawings === 1);
  },
  async 'the first visit in two tabs makes one layout'({ open }) {
    const tabs = [await open(), await open()];
    for (const [index, tab] of tabs.entries()) {
      await draw(tab, 200 + index * 100);
      await pause(1_500);
    }
    await waitUntil('both lines are stored', async () => (await stored(tabs[0])).drawings === 2);
    assert.equal((await stored(tabs[0])).layouts, 1);
  },
  async 'a layout that another tab deletes is stored again'({ open }) {
    const [here, there] = [await open(), await open()];
    await draw(here, 200);
    await waitUntil('the line is stored', async () => (await stored(here)).drawings === 1);
    await there.evaluate(() => {
      const keys = Object.keys(localStorage).filter((key) => key.startsWith('tealchart:layout/'));
      for (const key of keys) localStorage.removeItem(key);
    });
    await draw(here, 300);
    await here.locator('#notice', { hasText: 'was deleted in another tab' }).waitFor({ timeout: WAIT });
    await waitUntil('both lines are stored', async () => (await stored(here)).drawings === 2);
  },
  async 'a link shows a chart while the exchange fails, and opens when it answers'({ open, context }) {
    let isBroken = true;
    await context.route('https://api.hyperliquid.xyz/info', (route) =>
      isBroken && /Ctxs|perpDexs/.test(route.request().postData())
        ? route.fulfill({ status: 500 })
        : route.fallback(),
    );
    const page = await open('?market=xyz.GOLD&interval=1h');
    await page.locator('#notice', { hasText: '"xyz.GOLD" did not load' }).waitFor({ timeout: WAIT });
    assert.match(await page.title(), /^BTC/);
    assert.match(page.url(), /market=xyz\.GOLD/);
    isBroken = false;
    // It asks again after 15 seconds.
    await waitUntil('the market is there', async () => /^GOLD 4,000/.test(await page.title()), 2 * WAIT);
    assert.equal(await page.locator('#notice').isVisible(), false);
  },
  async 'an interval without candles is not taken over'({ open, url }) {
    const page = await open('?market=BTC&interval=59s');
    assert.equal(new URL(page.url()).search, '?market=BTC&interval=1h');
    await page.evaluate(() => {
      const saved = JSON.parse(localStorage['tealchart:settings']);
      saved.value.views[0].resolution = '59S';
      localStorage['tealchart:settings'] = JSON.stringify(saved);
    });
    await page.goto(url);
    await page.locator('#status', { hasText: /^Live$/ }).waitFor({ state: 'attached', timeout: WAIT });
    assert.equal(new URL(page.url()).search, '?market=BTC&interval=1h');
  },
};

export async function checkWhatIsKept(browser, url, size, options) {
  await Promise.all(
    Object.entries(CASES).map(async ([name, check]) => {
      const exchange = new FakeExchange();
      const context = await browser.newContext({ ...options, colorScheme: 'dark' });
      await exchange.install(context);
      const errors = [];
      const open = async (query = '') => {
        const page = await context.newPage();
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto(url + query);
        await page.locator('#status', { hasText: /^Live$/ }).waitFor({ state: 'attached', timeout: WAIT });
        await waitUntil('the chart has candles', async () =>
          /\bC\s+\d/.test(await page.locator('#charts').innerText()),
        );
        // The chart builds its buttons anew once it has its first candles.
        await pause(500);
        return page;
      };
      try {
        await check({ open, context, url, isPhone: size === 'phone' });
        assert.deepEqual(errors, []);
        console.log(`${size}, kept: ${name}`);
      } catch (error) {
        throw new Error(`${size}, ${name}: ${error.message}`, { cause: error });
      } finally {
        exchange.stop();
        await context.close();
      }
    }),
  );
}
