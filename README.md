# socketio-crypto-feed

Typed Socket.IO v4 real-time crypto market-data gateway and client in strict TypeScript. Streams live Hyperliquid WebSocket mid prices into per-coin Socket.IO rooms (`coin:BTC`, `coin:ETH`, etc.) and serves on-demand order books, multi-exchange price comparisons, Hyperliquid perpetuals funding/OI, OHLCV candles, and read-only wallet summaries across 10 exchanges with zero API keys required.

Built on the [Siebly](https://siebly.io) TypeScript exchange SDKs (full docs at [docs.siebly.com](https://docs.siebly.com/) and [siebly.com](https://siebly.com)).

## What it does

- **On-demand Hyperliquid WebSocket relay**: opens a single shared `@siebly/hyperliquid-api` `WebsocketClient` (`allMids`) when the first client joins a coin room and closes it automatically when the last subscriber disconnects.
- **Typed Socket.IO v4 events**: end-to-end typed `ServerToClientEvents` and `ClientToServerEvents` with structured `AckResult<T>` callbacks and a matching Promise-based client helper (`createCryptoFeedClient`).
- **10-exchange price comparison**: concurrent top-of-book fan-out with per-venue timeouts so one slow exchange never stalls the response.
- **Built-in live viewer**: start the server and open `http://127.0.0.1:3100` to see live Hyperliquid ticks and a 10-exchange BTC spread table, plus `GET /health` for readiness checks.

## Supported exchanges (10 active Siebly SDKs)

| Exchange | SDK package | GitHub repo | Docs |
| --- | --- | --- | --- |
| Hyperliquid | `@siebly/hyperliquid-api` | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) | [Hyperliquid docs](https://docs.siebly.com/hyperliquid/) |
| Binance | `binance` | [sieblyio/binance](https://github.com/sieblyio/binance) | [Siebly docs](https://docs.siebly.com/) |
| Bybit | `bybit-api` | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api) | [Siebly docs](https://docs.siebly.com/) |
| OKX | `okx-api` | [sieblyio/okx-api](https://github.com/sieblyio/okx-api) | [Siebly docs](https://docs.siebly.com/) |
| Bitget | `bitget-api` | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api) | [Siebly docs](https://docs.siebly.com/) |
| KuCoin | `kucoin-api` | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api) | [Siebly docs](https://docs.siebly.com/) |
| Gate.io | `gateio-api` | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api) | [Siebly docs](https://docs.siebly.com/) |
| Coinbase | `coinbase-api` | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api) | [Siebly docs](https://docs.siebly.com/) |
| Kraken | `@siebly/kraken-api` | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api) | [Siebly docs](https://docs.siebly.com/) |
| HTX | `@siebly/htx-api` | [sieblyio/htx-api](https://github.com/sieblyio/htx-api) | [Siebly docs](https://docs.siebly.com/) |

## Quick start

Requires Node.js 20+. No API keys are needed for any public market-data event.

```bash
npm install
npm run build
npm start
```

Then open `http://127.0.0.1:3100` in your browser, or run the live mainnet end-to-end smoke test:

```bash
npm run smoke
```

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

const snapshot = await client.comparePrices({ symbol: 'BTC' });
console.log(snapshot.tickers.length, snapshot.crossExchangeSpreadBps);

const off = client.onMidCoin((tick) => {
  console.log(tick.coin, tick.mid, tick.updatedAt);
});

await client.subscribeMids(['BTC', 'ETH', 'SOL', 'HYPE']);

// Later:
off();
await client.unsubscribeMids(['BTC', 'ETH', 'SOL', 'HYPE']);
client.disconnect();
```

## Socket.IO event reference

### Client to server (with typed acknowledgements)

- `exchanges:list` -> returns metadata for all 10 exchanges.
- `prices:compare` `{ symbol, exchanges?, timeoutMs? }` -> concurrent top-of-book snapshot across up to 10 exchanges with cross-exchange spread in bps.
- `orderbook:get` `{ exchange, symbol, depth? }` -> normalised L2 order book with bid/ask depth in USD.
- `hyperliquid:perps` `{ coins? }` -> mark price, oracle price, hourly funding, annualised funding APR, open interest, and 24h volume.
- `hyperliquid:candles` `{ coin, interval?, limit? }` -> OHLCV candle bars.
- `hyperliquid:account` `{ address }` -> read-only Hyperliquid perpetuals margin summary and open positions.
- `mids:subscribe` `string[]` -> joins `coin:<COIN>` rooms and starts the shared Hyperliquid `allMids` WebSocket stream.
- `mids:unsubscribe` `string[]` -> leaves the specified coin rooms and stops the upstream stream when idle.

### Server to client

- `mids:coin` `{ coin, mid, updatedAt }` -> emitted to `coin:<COIN>` subscribers.
- `mids:update` `{ updatedAt, updates }` -> batched tick for subscribed coins.
- `feed:status` `{ streamActive, subscribedCoins, clients }` -> emitted on initial connection.

## Extending with authenticated endpoints

All endpoints in this starter are public and read-only. If you extend the server to sign private exchange requests or place orders:

- Keep exchange API keys and private keys strictly on the server (never expose them to browser Socket.IO clients).
- Configure strict IP whitelists on every exchange API key.
- Grant only the minimum permissions required for the capabilities you actually use (for example, read-only or spot/futures trading without withdrawal rights).
- For Hyperliquid order placement, use a dedicated API/agent wallet rather than your main wallet private key (see the [Hyperliquid SDK documentation](https://docs.siebly.com/hyperliquid/)).

## Licence

MIT
