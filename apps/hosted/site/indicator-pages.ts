/** The HTML of the list of indicators, and of the page of each one. */
import type { Page } from './shell';
import { renderPicture, renderSharedCandles } from './indicator-picture';
import { INDICATORS, type Example } from './indicators';
import { escapeHtml } from './shell';

const GROUPS = ['Trend', 'Momentum', 'Volatility', 'Volume'] as const;

const pathOf = ({ id }: Example) => `/indicators/${id}`;
const titleOf = ({ name, title = name }: Example) => title;

// First, because the pictures of overlays need the scale of these candles.
const SHARED_CANDLES = renderSharedCandles(INDICATORS);

export const INDICATOR_PAGES: (Page & { file: string; html: string })[] = INDICATORS.map((indicator) => ({
  file: `indicators/${indicator.id}.html`,
  path: pathOf(indicator),
  title: `${titleOf(indicator)} · Tealchart`,
  description: indicator.shows,
  html: renderIndicator(indicator),
}));

export function renderList(): string {
  const groups = GROUPS.map((group) => {
    const entries = INDICATORS.filter((indicator) => indicator.group === group).map(
      (
        indicator,
      ) => `<li><a href="${pathOf(indicator)}">${renderPicture(indicator)}<b>${escapeHtml(titleOf(indicator))}</b></a>
          <p>${escapeHtml(indicator.shows)}</p></li>`,
    );
    return `<section aria-labelledby="${group.toLowerCase()}">
        <h2 id="${group.toLowerCase()}">${group}</h2>
        <ul class="indicators">${entries.join('')}</ul>
      </section>`;
  });
  return SHARED_CANDLES + groups.join('\n      ');
}

function renderSettings({ settings }: Example): string {
  if (!settings.length) return '<p>It has no settings.</p>';
  const rows = settings.map(
    ({ name, value, range = '' }) =>
      `<tr><th scope="row">${escapeHtml(name)}</th><td>${escapeHtml(value)}</td><td>${escapeHtml(range)}</td></tr>`,
  );
  return `<table class="settings">
          <thead><tr><th scope="col">Name</th><th scope="col">At first</th><th scope="col">Can be</th></tr></thead>
          <tbody>${rows.join('')}</tbody>
        </table>`;
}

function renderIndicator(indicator: Example): string {
  const others = INDICATORS.filter((other) => other.group === indicator.group && other !== indicator);
  const addPath = `/chart?add=${indicator.id}`;
  return `<main>
      <div class="opening">
        <div>
          <p class="back"><a href="/indicators">Indicators</a></p>
          <h1>${escapeHtml(titleOf(indicator))}</h1>
          <p>${escapeHtml(indicator.shows)}</p>
        </div>
        <a class="main-button" href="${addPath}">Add to chart</a>
      </div>
      <figure>
        <figcaption><b>BTC perpetual</b> <span>Hyperliquid, 1 hour candles, live</span></figcaption>
        <div id="front-chart" class="tall" data-indicator="${indicator.id}">
          <a href="${addPath}"><span class="unseen">Add ${escapeHtml(indicator.name)} to the chart</span></a>
          <noscript>${SHARED_CANDLES}${renderPicture(indicator)}</noscript>
        </div>
      </figure>
      <div class="columns">
        <section aria-labelledby="reading">
          <h2 id="reading">How people read it</h2>
          <p>${escapeHtml(indicator.reading)}</p>
        </section>
        <section aria-labelledby="settings">
          <h2 id="settings">Settings</h2>
          ${renderSettings(indicator)}
        </section>
      </div>
      <section aria-labelledby="source">
        <h2 id="source">Source</h2>
        <p>This is all of it, in TealScript, the language of the chart.</p>
        <pre><code>${escapeHtml(indicator.source)}</code></pre>
      </section>
      <section aria-labelledby="more">
        <h2 id="more">More about ${indicator.group.toLowerCase()}</h2>
        <p class="more">${others.map((other) => `<a href="${pathOf(other)}">${escapeHtml(other.name)}</a>`).join(' ')}</p>
      </section>
    </main>`;
}
