# socketio-crypto-feed

[![CI](https://github.com/harbourlark/socketio-crypto-feed/actions/workflows/ci.yml/badge.svg)](https://github.com/harbourlark/socketio-crypto-feed/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/socketio-crypto-feed.svg)](https://www.npmjs.com/package/socketio-crypto-feed)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-brightgreen)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

Typed Socket.IO v4 real-time crypto market-data gateway and client in strict TypeScript. Streams live Hyperliquid WebSocket mid prices into per-coin Socket.IO rooms (`coin:BTC`, `coin:ETH`, etc.) and serves on-demand order books, multi-exchange price comparisons, Hyperliquid perpetuals funding/OI, OHLCV candles, and read-only wallet summaries across 10 exchanges with zero API keys required.

Built on the [Siebly](https://siebly.io) TypeScript crypto exchange SDKs (full documentation at [docs.siebly.com](https://docs.siebly.com/), [Hyperliquid docs](https://docs.siebly.com/hyperliquid/), and [siebly.com](https://siebly.com)).

## Architecture

```text
                          +---------------------------+
  Browser / Node Client   |  socketio-crypto-feed     |    Lazy cached Siebly REST clients (10 venues)
  +-------------------+   |                           |   +--------------------------------------------+
  | createCryptoFeed  |<->|  Socket.IO v4 Server      |-->| Hyperliquid, Binance, Bybit, OKX, Bitget,  |
  | Client (typed)    |   |  + per-coin rooms         |   | KuCoin, Gate.io, Coinbase, Kraken, HTX     |
  +-------------------+   |  + strict input checks    |   +--------------------------------------------+
                          |  + GET / & GET /health    |
                          |                           |    On-demand shared WebSocket (auto start/stop)
                          |  HyperliquidMidRelay      |<--| @siebly/hyperliquid-api allMids stream     |
                          +---------------------------+
```

## Key features

- **On-demand Hyperliquid WebSocket relay**: opens a single shared `@siebly/hyperliquid-api` `WebsocketClient` (`allMids`) when the first client joins a coin room and closes it automatically when the last subscriber leaves or disconnects.
- **Lazy Siebly REST client cache**: each exchange creates at most one public SDK client on first request and reuses it across Socket.IO events (`getPublicClient`, `publicClientCacheSize`, `clearClientCache`).
- **End-to-end typed Socket.IO v4 events**: shared `ServerToClientEvents` and `ClientToServerEvents` with structured `AckResult<T>` callbacks, strict input validation (`ValidationError`), and a matching Promise-based client helper (`createCryptoFeedClient`).
- **10-exchange price comparison**: concurrent top-of-book fan-out with per-venue timeouts so one slow exchange never stalls the response.
- **Built-in live viewer and health endpoint**: start the server and open `http://127.0.0.1:3100` for live Hyperliquid ticks and a 10-exchange BTC spread table, plus `GET /health` for readiness checks.

## Supported exchanges (10 active Siebly SDKs)

| Exchange | SDK package | GitHub repo | Docs |
| --- | --- | --- | --- |
| Hyperliquid | `@siebly/hyperliquid-api` | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) | [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/) |
| Binance | `binance` | [sieblyio/binance](https://github.com/sieblyio/binance) | [docs.siebly.com/binance/](https://docs.siebly.com/binance/) |
| Bybit | `bybit-api` | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api) | [docs.siebly.com/bybit/](https://docs.siebly.com/bybit/) |
| OKX | `okx-api` | [sieblyio/okx-api](https://github.com/sieblyio/okx-api) | [docs.siebly.com/okx/](https://docs.siebly.com/okx/) |
| Bitget | `bitget-api` | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api) | [docs.siebly.com/bitget/](https://docs.siebly.com/bitget/) |
| KuCoin | `kucoin-api` | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api) | [docs.siebly.com/kucoin/](https://docs.siebly.com/kucoin/) |
| Gate.io | `gateio-api` | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api) | [docs.siebly.com/gateio/](https://docs.siebly.com/gateio/) |
| Coinbase | `coinbase-api` | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api) | [docs.siebly.com/coinbase/](https://docs.siebly.com/coinbase/) |
| Kraken | `@siebly/kraken-api` | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api) | [docs.siebly.com/kraken/](https://docs.siebly.com/kraken/) |
| HTX | `@siebly/htx-api` | [sieblyio/htx-api](https://github.com/sieblyio/htx-api) | [docs.siebly.com/htx/](https://docs.siebly.com/htx/) |

## Quick start

Requires Node.js 20+. No API keys are needed for any public market-data event.

```bash
npm install
npm run build
npm start
```

Then open `http://127.0.0.1:3100` in your browser, or run the live mainnet end-to-end smoke suite:

```bash
npm test
npm run smoke
```

## CLI options

```bash
npx socketio-crypto-feed --port 3100 --host 127.0.0.1 --throttle 200
```

| Flag | Environment variable | Default | Description |
| --- | --- | --- | --- |
| `-p, --port <port>` | `PORT` | `3100` | HTTP and Socket.IO port (`0` for ephemeral) |
| `-H, --host <host>` | `HOST` | `127.0.0.1` | Bind address |
| `-t, --throttle <ms>` | `THROTTLE_MS` | `200` | Hyperliquid `allMids` emit throttle in ms |
| `--cors <origins>` | | `*` | Comma-separated CORS origin allowlist |
| `-v, --version` | | | Print package version and exit |
| `-h, --help` | | | Print usage help and exit |

Invalid CLI flags or out-of-range values exit with code `2`.

## Programmatic usage

### Server

```ts
import { createCryptoFeedServer } from 'socketio-crypto-feed';

const server = createCryptoFeedServer({
  port: 3100,
  host: '127.0.0.1',
  throttleMs: 200,
});

const { url } = await server.listen();
console.log(`Listening on ${url}`);
```

### Typed client

```ts
import { createCryptoFeedClient } from 'socketio-crypto-feed';

const client = createCryptoFeedClient('http://127.0.0.1:3100');
await client.connect();

// Concurrent 10-exchange BTC comparison
const comparison = await client.comparePrices({ symbol: 'BTC' });
console.log(comparison.crossExchangeSpreadBps, 'bps across', comparison.tickers.length, 'venues');

// Hyperliquid perpetuals funding & open interest
const perps = await client.getHyperliquidPerps({ coins: ['BTC', 'ETH', 'SOL', 'HYPE'] });
console.log(perps);

// Subscribe to live Hyperliquid WebSocket mid prices
const stopListening = client.onMidCoin((event) => {
  console.log(`${event.coin}: $${event.mid} (${event.updatedAt})`);
});
await client.subscribeMids(['BTC', 'ETH', 'HYPE']);

// Later: clean up
stopListening();
await client.unsubscribeMids(['BTC', 'ETH', 'HYPE']);
client.disconnect();
```

## Socket.IO event reference

| Direction | Event | Payload / Acknowledgement |
| --- | --- | --- |
| Client -> Server | `exchanges:list` | `AckResult<ReadonlyArray<ExchangeInfo>>` |
| Client -> Server | `prices:compare` | `{ symbol, exchanges?, timeoutMs? }` -> `AckResult<ComparePricesResult>` |
| Client -> Server | `prices:summary` | `{ symbol, exchanges?, timeoutMs? }` | Median mid, spread bps, venue count, and fastest venue across up to 10 exchanges |
| `orderbook:get` | `{ exchange, symbol, depth? }` -> `AckResult<NormalizedOrderBook>` |
| Client -> Server | `orderbook:imbalance` | `{ exchange, symbol, depth? }` | Order book USD depth imbalance ratio (`-1..+1`) and dominant side |
| `hyperliquid:perps` | `{ coins? }` -> `AckResult<ReadonlyArray<HyperliquidPerp>>` |
| Client -> Server | `hyperliquid:funding-extremes` | `{ limit?, minDayVolumeUsd? }` | Top positive and negative Hyperliquid hourly funding rates and APRs |
| `hyperliquid:candles` | `{ coin, interval?, limit? }` -> `AckResult<ReadonlyArray<Candle>>` |
| Client -> Server | `hyperliquid:account` | `{ address }` -> `AckResult<HyperliquidAccount>` |
| Client -> Server | `mids:subscribe` | `coins[]` -> `AckResult<{ subscribed }>` |
| Client -> Server | `mids:unsubscribe` | `coins[]` -> `AckResult<{ unsubscribed }>` |
| Server -> Client | `mids:coin` | `{ coin, mid, updatedAt }` sent to `coin:<COIN>` rooms |
| Server -> Client | `mids:update` | `{ updatedAt, updates }` sent to `mids:all` room |
| Server -> Client | `feed:status` | `{ streamActive, subscribedCoins, clients }` on connect |

## Security and API keys

This gateway only queries public market data and read-only Hyperliquid wallet state, so no exchange API keys are required. If you extend it with authenticated endpoints from the Siebly SDKs, always configure strict IP whitelists on your exchange API keys and grant only the minimum permissions needed for the required capabilities. See [SECURITY.md](./SECURITY.md).

## Links

- Documentation: [docs.siebly.com](https://docs.siebly.com/) and [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/)
- Website: [siebly.io](https://siebly.io) and [siebly.com](https://siebly.com)
- Contributing: [CONTRIBUTING.md](./CONTRIBUTING.md)
- Changelog: [CHANGELOG.md](./CHANGELOG.md)
