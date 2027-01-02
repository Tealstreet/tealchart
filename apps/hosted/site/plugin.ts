/** Builds the pages: one HTML file for each, with the shared parts written into it. */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { BUILTIN_INDICATORS, isJailbreakIndicator } from '../../../packages/tealchart/src/indicators/builtinIndicators';
import { ORIGIN, renderFooter, renderHead, renderHeader, renderSitemap, type Page } from './shell';

/** The package also lists some that need code which this app does not have. The chart does not offer those. */
const OFFERED = BUILTIN_INDICATORS.filter((indicator) => !isJailbreakIndicator(indicator));

const CHART_TOOLS = `<select id="count" name="count" aria-label="Number of charts">
        <option value="1">1 chart</option>
        <option value="2">2 charts</option>
        <option value="4">4 charts</option>
      </select>
      <span id="status" role="status">Connecting</span>`;

/** As a sentence names them. */
const EXCHANGES = 'Hyperliquid and OKX';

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
};
export const PAGE_FILES = [...Object.keys(PAGES), '404.html'];

const NOT_FOUND: Page = { path: '/404', title: 'Not found · Tealchart', description: 'There is nothing here.' };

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
        if (`${path.slice(1)}.html` in PAGES) request.url = `${path}.html${query ? `?${query}` : ''}`;
        next();
      });
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, { path }) {
        const page = PAGES[path.slice(1)] ?? NOT_FOUND;
        const header =
          page.path === '/chart'
            ? renderHeader(page.path, CHART_TOOLS, '<button id="full-screen" type="button" hidden>Full screen</button>')
            : renderHeader(page.path);
        return html
          .replace('<!-- head -->', () => renderHead(page))
          .replace('<!-- header -->', () => header)
          .replace('<!-- footer -->', renderFooter)
          .replaceAll('<!-- exchanges -->', EXCHANGES)
          .replaceAll('<!-- indicator count -->', String(OFFERED.length));
      },
    },
    writeBundle() {
      writeFileSync(`${outDir}sitemap.xml`, renderSitemap(Object.values(PAGES)));
      writeFileSync(`${outDir}robots.txt`, `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n`);
    },
  };
}
