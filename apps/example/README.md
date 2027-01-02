# Example app

A page with one chart that uses only the built `@tealstreet/tealchart` package, as an app outside this repository would.

```bash
yarn install && yarn build:package  # at the root: builds packages/tealchart/dist
cd apps/example && yarn install
yarn dev                            # live Binance candles; add ?demo for made-up ones
yarn check:package                  # what CI runs
```

Run `yarn build:package` again after a change in `packages/`.

Apps in `apps/` are not in the root workspace and have a `yarn.lock` of their own. In the workspace, Yarn would give them
the chart's source instead of the build.
