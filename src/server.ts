import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import {
  EXCHANGE_INFOS,
  comparePricesAcrossExchanges,
  fetchHyperliquidAccount,
  fetchHyperliquidCandles,
  fetchHyperliquidPerps,
  fetchOrderBook,
  normalizeBase,
} from './exchanges.js';
import { HyperliquidMidRelay, coinRoom } from './feed.js';
import {
  ALL_EXCHANGES,
  VALID_CANDLE_INTERVALS,
  type ClientToServerEvents,
  type ExchangeId,
  type ServerToClientEvents,
} from './types.js';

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

const VALID_EXCHANGE_SET = new Set<string>(ALL_EXCHANGES);
const VALID_INTERVAL_SET = new Set<string>(VALID_CANDLE_INTERVALS);
const ETH_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

function isExchangeId(value: string): value is ExchangeId {
  return VALID_EXCHANGE_SET.has(value);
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
      if (cells[ev.coin]) cells[ev.coin].textContent = '$' + Number(ev.mid).toLocaleString(undefined, { maximumFractionDigits: 4 });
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
  const port = options.port ?? 3100;
  const host = options.host ?? '127.0.0.1';

  let relayRef: HyperliquidMidRelay | null = null;
  let ioRef: Server<ClientToServerEvents, ServerToClientEvents> | null = null;

  const httpServer = http.createServer((req, res) => {
    const url = req.url ?? '/';
    if (url === '/health') {
      const payload = JSON.stringify({
        ok: true,
        exchanges: EXCHANGE_INFOS.length,
        connectedClients: ioRef ? ioRef.engine.clientsCount : 0,
        hyperliquidStreamActive: relayRef ? relayRef.active : false,
        subscribedCoins: relayRef ? relayRef.getActiveCoins() : [],
      });
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(payload);
      return;
    }

    if (url === '/' || url === '/index.html') {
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

  const relay = new HyperliquidMidRelay(io, options.throttleMs ?? 200);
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
        if (!req || typeof req.symbol !== 'string' || req.symbol.trim().length === 0) {
          ack({ ok: false, error: 'symbol is required' });
          return;
        }
        if (req.exchanges) {
          for (const ex of req.exchanges) {
            if (!isExchangeId(ex)) {
              ack({ ok: false, error: `Unsupported exchange: ${String(ex)}` });
              return;
            }
          }
        }
        const data = await comparePricesAcrossExchanges(
          req.symbol,
          req.exchanges,
          req.timeoutMs ?? 8_000,
        );
        ack({ ok: true, data });
      } catch (err: unknown) {
        ack({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('orderbook:get', async (req, ack) => {
      if (typeof ack !== 'function') return;
      try {
        if (!req || typeof req.exchange !== 'string' || !isExchangeId(req.exchange)) {
          ack({ ok: false, error: `Unsupported exchange: ${String(req?.exchange)}` });
          return;
        }
        if (typeof req.symbol !== 'string' || req.symbol.trim().length === 0) {
          ack({ ok: false, error: 'symbol is required' });
          return;
        }
        const data = await fetchOrderBook(req.exchange, req.symbol, req.depth ?? 10);
        ack({ ok: true, data });
      } catch (err: unknown) {
        ack({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('hyperliquid:perps', async (req, ack) => {
      if (typeof ack !== 'function') return;
      try {
        const data = await fetchHyperliquidPerps(req?.coins);
        ack({ ok: true, data });
      } catch (err: unknown) {
        ack({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('hyperliquid:candles', async (req, ack) => {
      if (typeof ack !== 'function') return;
      try {
        if (!req || typeof req.coin !== 'string' || req.coin.trim().length === 0) {
          ack({ ok: false, error: 'coin is required' });
          return;
        }
        const interval = req.interval ?? '1h';
        if (!VALID_INTERVAL_SET.has(interval)) {
          ack({ ok: false, error: `Unsupported candle interval: ${String(interval)}` });
          return;
        }
        const data = await fetchHyperliquidCandles(req.coin, interval, req.limit ?? 24);
        ack({ ok: true, data });
      } catch (err: unknown) {
        ack({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('hyperliquid:account', async (req, ack) => {
      if (typeof ack !== 'function') return;
      try {
        if (!req || typeof req.address !== 'string' || !ETH_ADDRESS_RE.test(req.address)) {
          ack({ ok: false, error: 'Invalid Ethereum address (expected 0x + 40 hex chars)' });
          return;
        }
        const data = await fetchHyperliquidAccount(req.address);
        ack({ ok: true, data });
      } catch (err: unknown) {
        ack({ ok: false, error: toErrorMessage(err) });
      }
    });

    socket.on('mids:subscribe', async (coins, ack) => {
      try {
        const normalized = [
          ...new Set(
            (Array.isArray(coins) ? coins : [])
              .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
              .map(normalizeBase),
          ),
        ];
        if (normalized.length === 0) {
          ack?.({ ok: false, error: 'At least one coin symbol is required' });
          return;
        }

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
        const normalized = [
          ...new Set(
            (Array.isArray(coins) ? coins : [])
              .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
              .map(normalizeBase),
          ),
        ];
        for (const coin of normalized) {
          await socket.leave(coinRoom(coin));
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
      relay.stop();
      await new Promise<void>((resolve) => {
        io.close(() => {
          resolve();
        });
      });
    },
  };
}
