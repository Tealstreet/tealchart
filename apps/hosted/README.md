# Tealchart, the hosted app

The site at https://tealchart.flowstack.build: a front page, and the chart at `/chart`. It uses the packages of this
repository and runs on [Flowstack](https://flowstack.build).

```sh
cd apps/hosted
yarn install
yarn dev         # http://localhost:5173, without the rules of public/_headers
yarn build       # checks the types, then builds into dist/
yarn test        # the logic
yarn playwright install chromium-headless-shell
yarn test:page   # opens dist/ in a browser and uses it, with a fake exchange. Add names, such as `markets`, for parts of it.
```

| Path                    | What                                                                                                                                                                                                                                                                 |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `site/`, `*.html`       | One HTML file for each page. The build writes the shared head, header and footer into it.                                                                                                                                                                            |
| `src/front-page.ts`     | The front page. Its text is in the HTML, this adds prices and then the chart.                                                                                                                                                                                        |
| `src/markets-page.ts`   | The list of all markets. Only the rows on the screen are live.                                                                                                                                                                                                       |
| `src/indicators/`       | What the site knows about an indicator, and the words for those that come with the chart. A new one in the package stops the build until it has its words.                                                                                                           |
| `src/chart-page.ts`     | Connects the parts. Start reading here.                                                                                                                                                                                                                              |
| `src/feed/`             | Market data. `types.ts` is all that the app knows about an exchange. To add one, write a connector with recorded answers as its test, name it in `registry.ts`, and allow its addresses in `public/_headers`. Its code loads only when somebody opens that exchange. |
| `src/chart-pane.ts`     | One chart. All charts share one connection to the exchange.                                                                                                                                                                                                          |
| `src/chart-datafeed.ts` | Gives the chart the candles of a feed, and lets it fill what a lost connection missed                                                                                                                                                                                |
| `src/link.ts`           | The address of a view: `/?market=ETH&interval=15m`, with both repeated for several charts                                                                                                                                                                            |
| `src/chart.ts`          | The only file that imports the chart's package                                                                                                                                                                                                                       |
| `src/store/`            | What is kept between visits. `data-store.ts` says where: in the browser. Two tabs that draw on one market keep the drawings of both.                                                                                                                                 |
| `public/_headers`       | What the page may load and run. Only TealScript's worker may turn text into code, and it can reach no server.                                                                                                                                                        |

## Deploys

`.github/workflows/flowstack.yml` tests every push that changes the app or the chart. Then it puts `master` live, and
gives each branch called `hosted/...` a preview. If a test fails, the live version stays. Pull requests from forks do
not deploy. Delete a branch when it is merged: that removes its preview, and there is room for five.
