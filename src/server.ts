import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import {
  computeOrderBookImbalance,
  rankHyperliquidFundingExtremes,
  summariseCrossExchangeArbitrage,
} from './analytics.js';
import { publicClientCacheSize } from './clients.js';
import {
  EXCHANGE_INFOS,
  comparePricesAcrossExchanges,
  fetchHyperliquidAccount,
  fetchHyperliquidCandles,
  fetchHyperliquidPerps,
  fetchOrderBook,
} from './exchanges.js';
import { COIN_ROOM_PREFIX, HyperliquidMidRelay, coinRoom } from './feed.js';
import {
  validateAddress,
  validateCoins,
  validateDepth,
  validateExchange,
  validateExchanges,
  validateInterval,
  validateLimit,
  validateMinVolumeUsd,
  validatePort,
  validateSymbol,
  validateThrottleMs,
  validateTimeoutMs,
  validateTopN,
} from './validation.js';
import type { ClientToServerEvents, ServerToClientEvents } from './types.js';

export interface CryptoFeedServerOptions {
  readonly port?: number;
  readonly host?: string;
  readonly corsOrigin?: string | string[];
  readonly throttleMs?: number;
}

export interface CryptoFeedServer {
  readonly httpServer: http.Server;
  readonly io: Server<ClientToServerEvents, ServerToClientEvents>;
  readonly relay: HyperliquidMidRelay;
  readonly listen: () => Promise<{ readonly host: string; readonly port: number; readonly url: string }>;
  readonly close: () => Promise<void>;
}

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const DEMO_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Socket.IO Crypto Market Feed</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 900px; margin: 2rem auto; padding: 0 1rem; background: #0f172a; color: #e2e8f0; }
    h1 { font-size: 1.5rem; margin-bottom: 0.25rem; }
    p.sub { color: #94a3b8; margin-top: 0; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 0.75rem; margin: 1.25rem 0; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 8px; padding: 0.9rem; }
    .coin { font-size: 0.85rem; color: #94a3b8; }
    .price { font-size: 1.4rem; font-weight: 600; margin-top: 0.25rem; }
    table { width: 100%; border-collapse: collapse; margin-top: 1rem; background: #1e293b; border-radius: 8px; overflow: hidden; }
    th, td { text-align: left; padding: 0.6rem 0.75rem; border-bottom: 1px solid #334155; font-size: 0.9rem; }
    th { color: #94a3b8; font-weight: 600; }
    button { background: #3b82f6; color: #fff; border: 0; border-radius: 6px; padding: 0.5rem 0.9rem; cursor: pointer; font-weight: 600; }
  </style>
</head>
<body>
  <h1>Socket.IO Crypto Market Feed</h1>
  <p class="sub">Live Hyperliquid WebSocket mid prices and 10-exchange spot/perp snapshots (zero API keys).</p>
  <div class="grid" id="mids"></div>
  <div>
    <button id="refresh">Refresh 10-Exchange BTC Snapshot</button>
    <span id="meta" style="margin-left: 0.75rem; color: #94a3b8; font-size: 0.85rem;"></span>
  </div>
  <table>
    <thead><tr><th>Exchange</th><th>Market</th><th>Best Bid</th><th>Best Ask</th><th>Mid</th><th>Spread (bps)</th><th>Latency</th></tr></thead>
    <tbody id="rows"><tr><td colspan="7">Loading...</td></tr></tbody>
  </table>
  <script src="/socket.io/socket.io.js"></script>
  <script>
    const coins = ['BTC', 'ETH', 'SOL', 'HYPE'];
    const midsEl = document.getElementById('mids');
    const cells = {};
    for (const c of coins) {
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML = '<div class="coin">' + c + ' (Hyperliquid)</div><div class="price" id="p-' + c + '">--</div>';
      midsEl.appendChild(card);
      cells[c] = document.getElementById('p-' + c);
    }
    const socket = io();
    socket.on('connect', () => {
      socket.emit('mids:subscribe', coins);
      loadCompare();
    });
    socket.on('mids:coin', (ev) => {
      if (cells[ev.coin]) {
        cells[ev.coin].textContent = '$' + Number(ev.mid).toLocaleString(undefined, { maximumFractionDigits: 4 });
      }
    });
    function loadCompare() {
      socket.emit('prices:compare', { symbol: 'BTC' }, (res) => {
        if (!res.ok) return;
        const d = res.data;
        document.getElementById('meta').textContent =
          d.tickers.length + '/10 venues ok | Cross-exchange spread: ' + d.crossExchangeSpreadBps + ' bps';
        document.getElementById('rows').innerHTML = d.tickers.map((t) =>
          '<tr><td>' + t.exchange + '</td><td>' + t.market + '</td><td>' + t.bestBid + '</td><td>' + t.bestAsk + '</td><td>' + t.midPrice + '</td><td>' + t.spreadBps + '</td><td>' + t.latencyMs + 'ms</td></tr>'
        ).join('');
      });
    }
    document.getElementById('refresh').addEventListener('click', loadCompare);
  </script>
</body>
</html>`;

export function createCryptoFeedServer(options: CryptoFeedServerOptions = {}): CryptoFeedServer {
  const port = validatePort(options.port, 3100);
  const host = options.host?.trim() || '127.0.0.1';
  const throttleMs = validateThrottleMs(options.throttleMs, 200);

  let relayRef: HyperliquidMidRelay | null = null;
  let ioRef: Server<ClientToServerEvents, ServerToClientEvents> | null = null;
  let closed = false;

  const httpServer = http.createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (pathname === '/health') {
      const payload = JSON.stringify({
        ok: true,
        exchanges: EXCHANGE_INFOS.length,
        cachedClients: publicClientCacheSize(),
        connectedClients: ioRef ? ioRef.engine.clientsCount : 0,
        hyperliquidStreamActive: relayRef ? relayRef.active : false,
        subscribedCoins: relayRef ? relayRef.getActiveCoins() : [],
      });
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(payload);
      return;
    }

    if (pathname === '/' || pathname === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(DEMO_HTML);
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'Not found' }));
  });

  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: {
      origin: options.corsOrigin ?? '*',
    },
  });
  ioRef = io;

  const relay = new HyperliquidMidRelay(io, throttleMs);
  relayRef = relay;

  io.on('connection', (socket) => {
    socket.emit('feed:status', {
      streamActive: relay.active,
      subscribedCoins: relay.getActiveCoins(),
      clients: io.engine.clientsCount,
    });

    socket.on('exchanges:list', (ack) => {
      if (typeof ack !== 'function') return;
      ack({ ok: true, data: EXCHANGE_INFOS });
    });

    socket.on('prices:compare', async (req, ack) => {
      if (typeof ack !== 'function') return;
      try {
        const symbol = validateSymbol(req?.symbol);
        const exchanges = validateExchanges(req?.exchanges);
        const timeoutMs = validateTimeoutMs(req?.timeoutMs, 8_000);
        const data = await comparePricesAcrossExchanges(symbol, exchanges, timeoutMs);
        ack({ ok: true, data });
      } catch (err: unknown) {
        ack({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('prices:summary', async (req, ack) => {
      if (typeof ack !== 'function') return;
      try {
        const symbol = validateSymbol(req?.symbol);
        const exchanges = validateExchanges(req?.exchanges);
        const timeoutMs = validateTimeoutMs(req?.timeoutMs, 8_000);
        const comparison = await comparePricesAcrossExchanges(symbol, exchanges, timeoutMs);
        ack({ ok: true, data: summariseCrossExchangeArbitrage(comparison) });
      } catch (err: unknown) {
        ack({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('orderbook:get', async (req, ack) => {
      if (typeof ack !== 'function') return;
      try {
        const exchange = validateExchange(req?.exchange);
        const symbol = validateSymbol(req?.symbol);
        const depth = validateDepth(req?.depth, 10);
        const data = await fetchOrderBook(exchange, symbol, depth);
        ack({ ok: true, data });
      } catch (err: unknown) {
        ack({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('orderbook:imbalance', async (req, ack) => {
      if (typeof ack !== 'function') return;
      try {
        const exchange = validateExchange(req?.exchange);
        const symbol = validateSymbol(req?.symbol);
        const depth = validateDepth(req?.depth, 10);
        const book = await fetchOrderBook(exchange, symbol, depth);
        ack({ ok: true, data: computeOrderBookImbalance(book) });
      } catch (err: unknown) {
        ack({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('hyperliquid:perps', async (req, ack) => {
      if (typeof ack !== 'function') return;
      try {
        const coins =
          req?.coins === undefined
            ? undefined
            : validateCoins(req.coins, { allowEmpty: true, field: 'coins' });
        const data = await fetchHyperliquidPerps(coins);
        ack({ ok: true, data });
      } catch (err: unknown) {
        ack({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('hyperliquid:funding-extremes', async (req, ack) => {
      if (typeof ack !== 'function') return;
      try {
        const limit = validateTopN(req?.limit, 5, 50);
        const minDayVolumeUsd = validateMinVolumeUsd(req?.minDayVolumeUsd, 0);
        const perps = await fetchHyperliquidPerps();
        ack({
          ok: true,
          data: rankHyperliquidFundingExtremes(perps, { limit, minDayVolumeUsd }),
        });
      } catch (err: unknown) {
        ack({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('hyperliquid:candles', async (req, ack) => {
      if (typeof ack !== 'function') return;
      try {
        const coin = validateSymbol(req?.coin, 'coin');
        const interval = validateInterval(req?.interval, '1h');
        const limit = validateLimit(req?.limit, 24);
        const data = await fetchHyperliquidCandles(coin, interval, limit);
        ack({ ok: true, data });
      } catch (err: unknown) {
        ack({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('hyperliquid:account', async (req, ack) => {
      if (typeof ack !== 'function') return;
      try {
        const address = validateAddress(req?.address);
        const data = await fetchHyperliquidAccount(address);
        ack({ ok: true, data });
      } catch (err: unknown) {
        ack({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('mids:subscribe', async (coins, ack) => {
      try {
        const normalized = validateCoins(coins, { allowEmpty: false, field: 'coins' });

        for (const coin of normalized) {
          await socket.join(coinRoom(coin));
        }
        await socket.join('mids:all');
        await relay.ensureStarted();

        const updatedAt = new Date().toISOString();
        for (const coin of normalized) {
          const cached = relay.getCachedMid(coin);
          if (cached !== undefined) {
            socket.emit('mids:coin', { coin, mid: cached, updatedAt });
          }
        }

        ack?.({ ok: true, data: { subscribed: normalized } });
      } catch (err: unknown) {
        ack?.({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('mids:unsubscribe', async (coins, ack) => {
      try {
        const normalized = validateCoins(coins, { allowEmpty: false, field: 'coins' });
        for (const coin of normalized) {
          await socket.leave(coinRoom(coin));
        }
        const stillSubscribed = [...socket.rooms].some((room) =>
          room.startsWith(COIN_ROOM_PREFIX),
        );
        if (!stillSubscribed) {
          await socket.leave('mids:all');
        }
        relay.stopIfIdle();
        ack?.({ ok: true, data: { unsubscribed: normalized } });
      } catch (err: unknown) {
        ack?.({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('disconnect', () => {
      relay.stopIfIdle();
    });
  });

  return {
    httpServer,
    io,
    relay,
    listen: () =>
      new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, host, () => {
          httpServer.off('error', reject);
          const addr = httpServer.address() as AddressInfo;
          const url = `http://${addr.address}:${addr.port}`;
          resolve({ host: addr.address, port: addr.port, url });
        });
      }),
    close: async () => {
      if (closed) return;
      closed = true;
      relay.stop();
      await new Promise<void>((resolve) => {
        io.close(() => {
          resolve();
        });
      });
    },
  };
}
