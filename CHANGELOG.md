# Changelog

## 0.1.1 (2026-12-21)

- Added lazy per-exchange public Siebly SDK REST client cache (`src/clients.ts`) so all 10 exchanges reuse one public REST client across Socket.IO events.
- Added `ValidationError` and strict input validation and deduplication (`src/validation.ts`) across all Socket.IO event handlers and exchange helpers.
- Fixed `mids:unsubscribe` to leave the `mids:all` room once a socket has no remaining coin subscriptions, and made `server.close()` idempotent.
- Hardened `src/cli.ts` with `#!/usr/bin/env node`, `realpathSync` entrypoint guard, `--port`, `--host`, `--throttle`, `--cors`, `--version`, `--help`, and exit code `2` on invalid usage.
- Updated `package.json` with `bin`, subpath `exports`, `prepublishOnly`, clean `files` excluding `dist/smoke.*`, and broader keywords.
- Expanded live zero-key mainnet smoke suite to 10 checks and added `SECURITY.md`, `CONTRIBUTING.md`, and `CHANGELOG.md`.

## 0.1.0 (2026-12-20)

- Initial release: typed Socket.IO v4 server and client streaming live Hyperliquid WebSocket mid prices into per-coin rooms with 10-exchange market data via Siebly SDKs.
