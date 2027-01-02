# Example app

A page with one chart that uses only the built `@tealstreet/tealchart` package, as an app outside this repository would.

```bash
yarn install
yarn build:package                                          # at the root: builds packages/tealchart/dist
yarn workspace @tealstreet/tealchart-example dev            # live Binance candles; add ?demo for made-up ones
yarn workspace @tealstreet/tealchart-example check:package  # what CI runs
```

The example is part of the root workspace and links to the build, so run `yarn build:package` again after a change in
`packages/`. Other apps in `apps/` stay out of the workspace, with a `yarn.lock` of their own, so that their dependencies
do not change the root one.
