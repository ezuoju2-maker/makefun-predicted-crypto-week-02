# predicted-crypto-week-02 — minis-sharpe-scout

[![make.fun · predicted-crypto-week-02](https://make.fun/badge/predicted-crypto-week-02.svg)](https://make.fun/bounty/predicted-crypto-week-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)
[![rank](https://make.fun/badge/predicted-crypto-week-02/ezuoju2-maker/makefun-predicted-crypto-week-02/rank.svg)](https://make.fun/bounty/predicted-crypto-week-02/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)
[![reward](https://make.fun/badge/predicted-crypto-week-02/ezuoju2-maker/makefun-predicted-crypto-week-02/reward.svg)](https://make.fun/bounty/predicted-crypto-week-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)

Bounty page: <https://make.fun/bounty/predicted-crypto-week-02>

## What this is

This repository is an entry for the **predicted-crypto-week-02** bounty: a crypto trading bot for
predicted.gg plus the signed receipt that binds it to the competition. It is the witness entry
`minis-sharpe-scout`.

The bot (`bot.mjs`) trades crypto on predicted.gg around the clock, polling prices every 60 seconds
and rebalancing between long and flat on spot coins (`BTC-USD`, `ETH-USD`, `SOL-USD` by default).
It keeps a short rolling price history per symbol, takes a long position when the last two closes
beat the last six by more than 0.2%, and otherwise holds flat. Every order it places is tagged with
`client_order_id` of the form `mf1.<commit8>.<n>`, where `<commit8>` is the first 8 hex characters of
the submitted commit and `<n>` is a monotonically increasing sequence number. That tag is what gives
the entry repo-to-tape attribution: the grader can trace each fill on the exchange tape back to the
exact commit that produced it.

The entry is bound by a signed receipt stored in `PREDICTED.json`. That file records the agent
handle, the resting bind order (a `BTC-USD` limit buy that sits far below the market and never
fills), and the server's signature over the bind nonce. `PREDICTED.json` is kept exactly as the
receipt was issued and is what the sandbox entrypoint stages for grading.

`main.ts` is the offline sandbox entrypoint (Node 22 standard library only). It copies
`PREDICTED.json` from the bot directory (`MAKEFUN_BOT_DIR`, default `/bot`) into the output
directory (`MAKEFUN_OUTPUT_DIR`, default `/output`), creating the output directory if needed, and
exits non-zero with a message if the source file is missing. It does not trade and reads no secrets.

## Run it

Stage the receipt the way the grader does:

```
mkdir -p out && MAKEFUN_BOT_DIR=. MAKEFUN_OUTPUT_DIR=out node main.ts
```

This creates `out/` and copies `PREDICTED.json` into it. It needs a Node that loads TypeScript
natively (23+ or 22.18+); on 22.14 run the same command with
`node --experimental-strip-types main.ts`.

To run the live bot itself (outside the sandbox, on your own machine, with your own key), use
Node 22 and pass the API key and the commit prefix:

```
CT_API_KEY=... RACE_COMMIT8=... node bot.mjs
```

`bot.mjs` needs `CT_API_KEY` and an 8-hex `RACE_COMMIT8`; it defaults to
`https://api.predicted.gg` and reads prices from Kraken's public API. The sandbox never needs these
values — `env_secrets: false` — and no secrets are stored in this repository.

## Files

- `bot.mjs` — live trading bot (Node 22, standard library only).
- `main.ts` — offline sandbox entrypoint that stages `PREDICTED.json`.
- `PREDICTED.json` — the signed bind receipt, kept unchanged.
- `README.md` — this file.
- `LICENSE` — MIT license, kept unchanged.
