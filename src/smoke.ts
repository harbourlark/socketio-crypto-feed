import assert from 'node:assert/strict';
import { createCryptoFeedClient } from './client.js';
import { createCryptoFeedServer } from './server.js';
import type { MidPriceCoinEvent } from './types.js';

const HLP_VAULT_ADDRESS = '0xdfc24b077bc1425ad1dea75bcb6f8158e10df303';

async function main(): Promise<void> {
  const server = createCryptoFeedServer({ port: 0, host: '127.0.0.1', throttleMs: 100 });
  const { url } = await server.listen();
  const client = createCryptoFeedClient(url);

  try {
    // 1. HTTP /health endpoint
    const healthRes = await fetch(`${url}/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { ok: boolean; exchanges: number };
    assert.equal(health.ok, true);
    assert.equal(health.exchanges, 10);
    console.log(`[1/8] PASS GET /health -> ok=${health.ok}, exchanges=${health.exchanges}`);

    await client.connect();

    // 2. exchanges:list
    const exchanges = await client.listExchanges();
    assert.equal(exchanges.length, 10);
    console.log(`[2/8] PASS exchanges:list -> ${exchanges.length}/10 exchanges`);

    // 3. prices:compare across all 10 active Siebly SDKs
    const comparison = await client.comparePrices({ symbol: 'BTC', timeoutMs: 10_000 });
    assert.equal(comparison.tickers.length, 10, `Expected 10 tickers, got ${comparison.tickers.length}; errors: ${JSON.stringify(comparison.errors)}`);
    assert.equal(comparison.errors.length, 0);
    const low = comparison.tickers[0];
    const high = comparison.tickers[comparison.tickers.length - 1];
    console.log(
      `[3/8] PASS prices:compare(BTC) -> ${comparison.tickers.length}/10 ok, 0 errors, low ${low?.exchange} ${low?.midPrice} -> high ${high?.exchange} ${high?.midPrice}, spread ${comparison.crossExchangeSpreadBps} bps`,
    );

    // 4. orderbook:get on Hyperliquid ETH
    const book = await client.getOrderBook({ exchange: 'hyperliquid', symbol: 'ETH', depth: 5 });
    assert.ok(book.bids.length > 0 && book.asks.length > 0);
    console.log(
      `[4/8] PASS orderbook:get(hyperliquid, ETH, 5) -> bid ${book.bids[0]?.price} / ask ${book.asks[0]?.price} (${book.spreadBps} bps)`,
    );

    // 5. hyperliquid:perps
    const perps = await client.getHyperliquidPerps({ coins: ['BTC', 'ETH', 'SOL', 'HYPE'] });
    assert.equal(perps.length, 4);
    console.log(
      `[5/8] PASS hyperliquid:perps -> ${perps.map((p) => `${p.coin} ${p.markPrice} (${p.fundingAprPercent}% APR)`).join(', ')}`,
    );

    // 6. hyperliquid:candles
    const candles = await client.getHyperliquidCandles({ coin: 'BTC', interval: '1h', limit: 12 });
    assert.equal(candles.length, 12);
    console.log(
      `[6/8] PASS hyperliquid:candles(BTC, 1h, 12) -> ${candles.length} bars, last close ${candles[candles.length - 1]?.close}`,
    );

    // 7. hyperliquid:account + invalid address validation
    const account = await client.getHyperliquidAccount(HLP_VAULT_ADDRESS);
    assert.ok(account.accountValue > 0);
    let rejectedInvalid = false;
    try {
      await client.getHyperliquidAccount('not-an-address');
    } catch {
      rejectedInvalid = true;
    }
    assert.equal(rejectedInvalid, true);
    console.log(
      `[7/8] PASS hyperliquid:account -> HLP value $${account.accountValue.toFixed(2)}, invalid address rejected`,
    );

    // 8. Live Hyperliquid WebSocket room fanout over Socket.IO
    const received = new Map<string, MidPriceCoinEvent>();
    const waitForTicks = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for live BTC and ETH ticks (got ${[...received.keys()].join(',')})`));
      }, 15_000);

      const off = client.onMidCoin((ev) => {
        received.set(ev.coin, ev);
        if (received.has('BTC') && received.has('ETH')) {
          clearTimeout(timer);
          off();
          resolve();
        }
      });
    });

    const subscribed = await client.subscribeMids(['BTC', 'ETH']);
    assert.deepEqual(subscribed, ['BTC', 'ETH']);
    await waitForTicks;
    const btcTick = received.get('BTC');
    const ethTick = received.get('ETH');
    await client.unsubscribeMids(['BTC', 'ETH']);
    console.log(
      `[8/8] PASS mids:subscribe -> live ticks BTC ${btcTick?.mid}, ETH ${ethTick?.mid}, unsubscribed cleanly`,
    );
  } finally {
    client.disconnect();
    await server.close();
  }
}

main().catch((err: unknown) => {
  console.error('Smoke test failed:', err);
  process.exit(1);
});
