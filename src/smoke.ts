import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { clearClientCache, publicClientCacheSize } from './clients.js';
import { createCryptoFeedClient } from './client.js';
import { createCryptoFeedServer } from './server.js';
import type { ExchangeId, MidPriceCoinEvent } from './types.js';

const HLP_VAULT_ADDRESS = '0xdfc24b077bc1425ad1dea75bcb6f8158e10df303';

async function expectReject(fn: () => Promise<unknown>, label: string): Promise<void> {
  let failed = false;
  try {
    await fn();
  } catch {
    failed = true;
  }
  assert.equal(failed, true, `Expected rejection for ${label}`);
}

async function main(): Promise<void> {
  clearClientCache();
  assert.equal(publicClientCacheSize(), 0);

  const server = createCryptoFeedServer({ port: 0, host: '127.0.0.1', throttleMs: 100 });
  const { url } = await server.listen();
  const client = createCryptoFeedClient(url);

  try {
    // 1. HTTP /health, /, and 404 routes
    const healthRes = await fetch(`${url}/health?probe=1`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as {
      ok: boolean;
      exchanges: number;
      cachedClients: number;
    };
    assert.equal(health.ok, true);
    assert.equal(health.exchanges, 10);
    assert.equal(health.cachedClients, 0);

    const homeRes = await fetch(`${url}/`);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.ok(homeHtml.includes('Socket.IO Crypto Market Feed'));

    const missingRes = await fetch(`${url}/does-not-exist`);
    assert.equal(missingRes.status, 404);
    console.log(`[1/13] PASS HTTP routes -> /health ok=true (10 exchanges), / HTML 200, 404 JSON`);

    await client.connect();

    // 2. exchanges:list
    const exchanges = await client.listExchanges();
    assert.equal(exchanges.length, 10);
    console.log(`[2/13] PASS exchanges:list -> ${exchanges.length}/10 active Siebly SDK exchanges`);

    // 3. prices:compare across all 10 active Siebly SDKs + lazy client cache warm-up
    const comparison = await client.comparePrices({ symbol: 'BTC', timeoutMs: 10_000 });
    assert.equal(
      comparison.tickers.length,
      10,
      `Expected 10 tickers, got ${comparison.tickers.length}; errors: ${JSON.stringify(comparison.errors)}`,
    );
    assert.equal(comparison.errors.length, 0);
    assert.equal(publicClientCacheSize(), 10);
    const low = comparison.tickers[0];
    const high = comparison.tickers[comparison.tickers.length - 1];
    console.log(
      `[3/13] PASS prices:compare(BTC) -> ${comparison.tickers.length}/10 ok, 0 errors, cache=${publicClientCacheSize()}/10, low ${low?.exchange} ${low?.midPrice} -> high ${high?.exchange} ${high?.midPrice}, spread ${comparison.crossExchangeSpreadBps} bps`,
    );

    // 4. Deduplicated subset comparison reuses cached clients
    const subset = await client.comparePrices({
      symbol: 'ETH-USDT',
      exchanges: ['hyperliquid', 'binance', 'hyperliquid'],
      timeoutMs: 10_000,
    });
    assert.equal(subset.symbol, 'ETH');
    assert.equal(subset.tickers.length, 2);
    assert.equal(publicClientCacheSize(), 10);
    console.log(
      `[4/13] PASS prices:compare(ETH-USDT dedup) -> 2 unique venues, cache reused (${publicClientCacheSize()}/10)`,
    );

    // 5. orderbook:get on Hyperliquid ETH
    const book = await client.getOrderBook({ exchange: 'hyperliquid', symbol: 'ETH', depth: 5 });
    assert.ok(book.bids.length > 0 && book.asks.length > 0);
    console.log(
      `[5/13] PASS orderbook:get(hyperliquid, ETH, 5) -> bid ${book.bids[0]?.price} / ask ${book.asks[0]?.price} (${book.spreadBps} bps)`,
    );

    // 6. hyperliquid:perps with coin deduplication
    const perps = await client.getHyperliquidPerps({ coins: ['BTC', 'ETH', 'SOL', 'HYPE', 'btc'] });
    assert.equal(perps.length, 4);
    console.log(
      `[6/13] PASS hyperliquid:perps -> ${perps.map((p) => `${p.coin} ${p.markPrice} (${p.fundingAprPercent}% APR)`).join(', ')}`,
    );

    // 7. hyperliquid:candles
    const candles = await client.getHyperliquidCandles({ coin: 'BTC', interval: '1h', limit: 12 });
    assert.equal(candles.length, 12);
    console.log(
      `[7/13] PASS hyperliquid:candles(BTC, 1h, 12) -> ${candles.length} bars, last close ${candles[candles.length - 1]?.close}`,
    );

    // 8. hyperliquid:account
    const account = await client.getHyperliquidAccount(HLP_VAULT_ADDRESS);
    assert.ok(account.accountValue > 0);
    console.log(
      `[8/13] PASS hyperliquid:account -> HLP value $${account.accountValue.toFixed(2)}`,
    );

    // 9. Strict input validation across events
    await expectReject(() => client.comparePrices({ symbol: '   ' }), 'empty symbol');
    await expectReject(
      () => client.comparePrices({ symbol: 'BTC', exchanges: ['unknown' as ExchangeId] }),
      'invalid exchange',
    );
    await expectReject(
      () => client.comparePrices({ symbol: 'BTC', timeoutMs: 50 }),
      'too-low timeoutMs',
    );
    await expectReject(
      () => client.getOrderBook({ exchange: 'hyperliquid', symbol: 'ETH', depth: 999 }),
      'out-of-range depth',
    );
    await expectReject(
      () => client.getHyperliquidCandles({ coin: 'BTC', interval: '99m' as '1h', limit: 10 }),
      'invalid interval',
    );
    await expectReject(
      () => client.getHyperliquidCandles({ coin: 'BTC', interval: '1h', limit: 0 }),
      'invalid limit',
    );
    await expectReject(() => client.getHyperliquidAccount('not-an-address'), 'invalid address');
    await expectReject(() => client.subscribeMids([]), 'empty mids subscribe');
    console.log('[9/13] PASS validation -> 8 invalid input cases cleanly rejected');

    // 10. prices:summary across all 10 active Siebly SDKs
    const summary = await client.getPricesSummary({ symbol: 'BTC', timeoutMs: 10_000 });
    assert.equal(summary.venueCount, 10);
    assert.equal(summary.failedCount, 0);
    assert.ok(summary.medianMidPrice !== null && summary.medianMidPrice > 0);
    assert.ok(summary.fastestExchange !== null && summary.fastestLatencyMs !== null);
    console.log(
      `[10/13] PASS prices:summary(BTC) -> ${summary.venueCount}/10 ok, median ${summary.medianMidPrice}, spread ${summary.crossExchangeSpreadBps} bps, fastest ${summary.fastestExchange} (${summary.fastestLatencyMs}ms)`,
    );

    // 11. orderbook:imbalance on Hyperliquid BTC
    const imbalance = await client.getOrderBookImbalance({
      exchange: 'hyperliquid',
      symbol: 'BTC',
      depth: 10,
    });
    assert.equal(imbalance.exchange, 'hyperliquid');
    assert.ok(imbalance.totalDepthUsd > 0);
    assert.ok(imbalance.imbalanceRatio >= -1 && imbalance.imbalanceRatio <= 1);
    console.log(
      `[11/13] PASS orderbook:imbalance(hyperliquid, BTC, 10) -> side=${imbalance.side}, ratio=${imbalance.imbalanceRatio}, totalDepth=${imbalance.totalDepthUsd}`,
    );

    // 12. hyperliquid:funding-extremes with volume filter
    const extremes = await client.getHyperliquidFundingExtremes({
      limit: 3,
      minDayVolumeUsd: 1_000_000,
    });
    assert.ok(extremes.evaluatedCount > 0);
    assert.ok(extremes.topPositive.length + extremes.topNegative.length > 0);
    console.log(
      `[12/13] PASS hyperliquid:funding-extremes -> evaluated=${extremes.evaluatedCount}, topPos=${extremes.topPositive[0]?.coin ?? 'none'}, topNeg=${extremes.topNegative[0]?.coin ?? 'none'}`,
    );

    // 13. Live Hyperliquid WebSocket room fanout over Socket.IO + idle teardown + CLI flags
    const received = new Map<string, MidPriceCoinEvent>();
    const waitForTicks = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(
          new Error(
            `Timed out waiting for live BTC and ETH ticks (got ${[...received.keys()].join(',')})`,
          ),
        );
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

    const subscribed = await client.subscribeMids(['BTC', 'ETH', 'btc']);
    assert.deepEqual(subscribed, ['BTC', 'ETH']);
    await waitForTicks;
    const btcTick = received.get('BTC');
    const ethTick = received.get('ETH');
    await client.unsubscribeMids(['BTC', 'ETH']);
    assert.equal(server.relay.active, false);

    const cliPath = fileURLToPath(new URL('./cli.js', import.meta.url));
    const helpOut = execFileSync(process.execPath, [cliPath, '--help'], { encoding: 'utf8' });
    assert.ok(helpOut.includes('Usage: socketio-crypto-feed'));
    const verOut = execFileSync(process.execPath, [cliPath, '--version'], { encoding: 'utf8' }).trim();
    assert.match(verOut, /^\d+\.\d+\.\d+/);
    let cliBadExit = 0;
    try {
      execFileSync(process.execPath, [cliPath, '--unknown-flag'], { stdio: 'pipe' });
    } catch (err: unknown) {
      cliBadExit = (err as { status?: number }).status ?? 0;
    }
    assert.equal(cliBadExit, 2);

    console.log(
      `[13/13] PASS mids:subscribe + CLI -> live BTC ${btcTick?.mid}, ETH ${ethTick?.mid}, idle relay stopped, CLI --help/--version/exit-2 ok`,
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
