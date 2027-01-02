/** Builds the pages: one HTML file for each, with the shared parts written into it. */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { INDICATOR_PAGES, renderList } from './indicator-pages';
import { INDICATORS } from './indicators';
import { ORIGIN, renderFooter, renderHead, renderHeader, renderSitemap, type Page } from './shell';

const CHART_TOOLS = `<select id="count" name="count" aria-label="Number of charts">
        <option value="1">1 chart</option>
        <option value="2">2 charts</option>
        <option value="4">4 charts</option>
      </select>
      <span id="status" role="status">Connecting</span>`;

/** As a sentence names them. */
const EXCHANGES = 'Hyperliquid, OKX and Bitget, and every spot market on Binance';

const PAGES: Record<string, Page> = {
  'index.html': {
    path: '/',
    title: 'Tealchart: live charts for crypto markets',
    description: `Live charts for every perpetual and spot market on ${EXCHANGES}, with indicators and drawing tools. Free, open source and without an account.`,
  },
  'chart.html': {
    path: '/chart',
    title: 'Chart · Tealchart',
    description: `A live chart for every perpetual and spot market on ${EXCHANGES}, with indicators and drawing tools.`,
  },
  'markets.html': {
    path: '/markets',
    title: 'Markets · Tealchart',
    description: `Price, change and volume of every perpetual and spot market on ${EXCHANGES}, live.`,
  },
  'indicators.html': {
    path: '/indicators',
    title: 'Indicators · Tealchart',
    description: `${INDICATORS.length} indicators for charts: what each one shows, how people read it, and how it looks on real candles.`,
  },
};
/** All indicators have pages of this form. The build makes one file for each of them from it. */
const INDICATOR_FILE = 'indicator.html';
export const PAGE_FILES = [...Object.keys(PAGES), INDICATOR_FILE, '404.html'];

const NOT_FOUND: Page = { path: '/404', title: 'Not found · Tealchart', description: 'There is nothing here.' };

const fillIndicator = (form: string, page: (typeof INDICATOR_PAGES)[number]) =>
  form
    .replace('<!-- head -->', () => renderHead(page))
    .replace('<!-- header -->', () => renderHeader(page.path))
    .replace('<!-- indicator -->', () => page.html)
    .replace('<!-- footer -->', renderFooter);

export function createSite(): Plugin {
  let outDir = '';
  return {
    name: 'site',
    configResolved({ build, root }) {
      outDir = fileURLToPath(new URL(`${build.outDir}/`, `file://${root}/`));
    },
    configureServer({ middlewares }) {
      middlewares.use((request, _response, next) => {
        // As the live site does it: the address of `chart.html` is `/chart`.
        const [path, query] = (request.url ?? '').split('?');
        if (INDICATOR_PAGES.some((page) => page.path === path)) request.url = `/${INDICATOR_FILE}`;
        if (`${path.slice(1)}.html` in PAGES) request.url = `${path}.html${query ? `?${query}` : ''}`;
        next();
      });
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, { path, originalUrl }) {
        // While somebody works on the site, there is no build that makes the pages from it.
        const shown = INDICATOR_PAGES.find((page) => page.path === originalUrl);
        if (path === `/${INDICATOR_FILE}`) return shown ? fillIndicator(html, shown) : html;
        const page = PAGES[path.slice(1)] ?? NOT_FOUND;
        const header =
          page.path === '/chart'
            ? renderHeader(page.path, CHART_TOOLS, '<button id="full-screen" type="button" hidden>Full screen</button>')
            : renderHeader(page.path);
        return html
          .replace('<!-- head -->', () => renderHead(page))
          .replace('<!-- header -->', () => header)
          .replace('<!-- footer -->', renderFooter)
          .replace('<!-- indicators -->', renderList)
          .replaceAll('<!-- exchanges -->', EXCHANGES)
          .replaceAll('<!-- indicator count -->', String(INDICATORS.length));
      },
    },
    writeBundle() {
      const form = readFileSync(outDir + INDICATOR_FILE, 'utf8');
      mkdirSync(`${outDir}indicators`);
      for (const page of INDICATOR_PAGES) writeFileSync(outDir + page.file, fillIndicator(form, page));
      rmSync(outDir + INDICATOR_FILE);
      writeFileSync(`${outDir}sitemap.xml`, renderSitemap([...Object.values(PAGES), ...INDICATOR_PAGES]));
      writeFileSync(`${outDir}robots.txt`, `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n`);
    },
  };
}
