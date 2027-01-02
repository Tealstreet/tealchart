/** What all pages share. The build writes it into each HTML file, so that it is there without JavaScript. */

export const ORIGIN = 'https://tealchart.flowstack.build';

export interface Page {
  /** Without the ending, as in the address. */
  path: string;
  title: string;
  description: string;
}

const SOURCE = 'https://github.com/Tealstreet/tealchart';
/** A page gets its link when it is there. */
const NAVIGATION = [
  { path: '/chart', name: 'Chart' },
  { path: '/markets', name: 'Markets' },
  { path: '/indicators', name: 'Indicators' },
];

export const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

/** `theme.js` runs before the first paint, so that nobody sees the other colors first. */
export const renderHead = ({ path, title, description }: Page) => `
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="canonical" href="${ORIGIN}${path}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Tealchart" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="${ORIGIN}${path}" />
    <meta property="og:image" content="${ORIGIN}/picture.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="A candle chart of BTC in Tealchart" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="theme-color" content="#16171a" />
    <link rel="icon" href="/icon.svg" type="image/svg+xml" />
    <script src="/theme.js"></script>`;

const LOGO = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M6 2v16M14 2v16" stroke="currentColor" stroke-width="1.5"/><path d="M3.5 6h5v7h-5zM11.5 4.5h5v8h-5z" fill="currentColor"/></svg>`;

const renderLinks = (current: string) =>
  NAVIGATION.map(
    ({ path, name }) =>
      `<a href="${path}"${path === current ? ' aria-current="page"' : current.startsWith(`${path}/`) ? ' aria-current="true"' : ''}>${name}</a>`,
  ).join('\n        ');

const ABOUT_LINKS = `<a href="${SOURCE}">Source</a>
        <a href="/LICENSE.txt">License</a>
        <a href="https://flowstack.build">Built on Flowstack</a>`;

/** `tools` are the page's own controls. The account gets its place at the right end. */
export const renderHeader = (current: string, tools = '', menu = '') => `<header id="site">
      <a class="logo" href="/" aria-label="Tealchart, front page">${LOGO}<span>Tealchart</span></a>
      <nav aria-label="Pages">
        ${renderLinks(current)}
      </nav>
      ${tools}
      <div class="end">
        ${current === '/chart' ? '<a class="credit" href="https://flowstack.build">Built on Flowstack</a>' : ''}
        <button id="theme" type="button">Light</button>
        <div id="account"></div>
        <button id="menu-button" type="button" popovertarget="menu">Menu</button>
      </div>
      <div id="menu" popover>
        <nav aria-label="Menu">
        ${renderLinks(current)}
        ${menu}
        ${ABOUT_LINKS}
        </nav>
      </div>
    </header>`;

export const renderFooter = () => `<footer id="about">
      <nav aria-label="About">
        ${renderLinks('')}
        ${ABOUT_LINKS}
      </nav>
    </footer>`;

export const renderSitemap = (pages: readonly Page[]) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(({ path }) => `  <url><loc>${ORIGIN}${path}</loc></url>`).join('\n')}
</urlset>
`;
