# Changelog

## 0.2.0 (2026-12-21)

- Added pure market-data analytics module (`src/analytics.ts`, subpath export `socketio-crypto-feed/analytics`): `computeOrderBookImbalance`, `rankHyperliquidFundingExtremes`, and `summariseCrossExchangeArbitrage`.
- Added 3 new typed Socket.IO v4 events and matching `CryptoFeedClient` methods: `orderbook:imbalance` (`getOrderBookImbalance`), `hyperliquid:funding-extremes` (`getHyperliquidFundingExtremes`), and `prices:summary` (`getPricesSummary`), plus `onFeedStatus` listener helper.
- Added `validateMinVolumeUsd` and `validateTopN` strict input validators.
- Added zero-network `node:test` unit and local Socket.IO handshake test suite (`test/feed.test.mjs`), wired into `npm test`, `prepublishOnly`, and GitHub Actions CI (Node 20 and 22).
- Expanded live zero-key mainnet smoke suite to 13 checks covering all 10 active Siebly SDKs and all new v0.2.0 events.

## 0.1.1 (2026-12-21)

- Added lazy per-exchange public Siebly SDK REST client cache (`src/clients.ts`) so all 10 exchanges reuse one public REST client across Socket.IO events.
- Added `ValidationError` and strict input validation and deduplication (`src/validation.ts`) across all Socket.IO event handlers and exchange helpers.
- Fixed `mids:unsubscribe` to leave the `mids:all` room once a socket has no remaining coin subscriptions, and made `server.close()` idempotent.
- Hardened `src/cli.ts` with `#!/usr/bin/env node`, `realpathSync` entrypoint guard, `--port`, `--host`, `--throttle`, `--cors`, `--version`, `--help`, and exit code `2` on invalid usage.
- Updated `package.json` with `bin`, subpath `exports`, `prepublishOnly`, clean `files` excluding `dist/smoke.*`, and broader keywords.
- Expanded live zero-key mainnet smoke suite to 10 checks and added `SECURITY.md`, `CONTRIBUTING.md`, and `CHANGELOG.md`.

## 0.1.0 (2026-12-20)

- Initial release: typed Socket.IO v4 server and client streaming live Hyperliquid WebSocket mid prices into per-coin rooms with 10-exchange market data via Siebly SDKs.
