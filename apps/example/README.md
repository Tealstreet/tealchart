# Example app

A page with one chart that uses only the built `@tealstreet/tealchart` package, as an app outside this repository would.

```bash
yarn install
yarn build:package                                          # at the root: builds packages/tealchart/dist
yarn workspace @tealstreet/tealchart-example dev            # live Binance candles; add ?demo for made-up ones
yarn workspace @tealstreet/tealchart-example check:package  # what CI runs
```

An app in `apps/` depends on the built package with `"@tealstreet/tealchart": "link:../../packages/tealchart/dist"`.
A plain version would give it the source. After a change in `packages/`, run `yarn build:package` again.
