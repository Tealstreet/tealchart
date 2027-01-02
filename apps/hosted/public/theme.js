// Sets the colors before the first paint. Everything else about them is in src/site/theme.ts.
(() => {
  let theme;
  try {
    theme = JSON.parse(localStorage.getItem('tealchart:theme')).value;
  } catch {
    // Nothing is stored, or the browser forbids to look.
  }
  if (theme !== 'dark' && theme !== 'light')
    theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
})();
