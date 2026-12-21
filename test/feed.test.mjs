import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_EXCHANGES,
  ValidationError,
  coinRoom,
  computeOrderBookImbalance,
  createCryptoFeedClient,
  createCryptoFeedServer,
  rankHyperliquidFundingExtremes,
  summariseCrossExchangeArbitrage,
  validateAddress,
  validateCoins,
  validateDepth,
  validateExchange,
  validateExchanges,
  validateMinVolumeUsd,
  validateSymbol,
  validateTopN,
} from '../dist/index.js';

describe('analytics: computeOrderBookImbalance', () => {
  it('detects bid-heavy imbalance', () => {
    const res = computeOrderBookImbalance({
      exchange: 'hyperliquid',
      market: 'BTC',
      symbol: 'BTC',
      bids: [
        { price: 100_000, size: 2 },
        { price: 99_990, size: 1 },
      ],
      asks: [{ price: 100_010, size: 0.5 }],
      spreadBps: 1,
      topBidDepthUsd: 299_990,
      topAskDepthUsd: 50_005,
      latencyMs: 12,
      timestampMs: 1_700_000_000_000,
    });
    assert.equal(res.side, 'bid');
    assert.ok(res.imbalanceRatio > 0.5);
    assert.equal(res.levels, 2);
    assert.equal(res.totalDepthUsd, res.bidDepthUsd + res.askDepthUsd);
  });

  it('detects ask-heavy imbalance', () => {
    const res = computeOrderBookImbalance({
      exchange: 'binance',
      market: 'ETHUSDT',
      symbol: 'ETH',
      bids: [{ price: 3000, size: 1 }],
      asks: [{ price: 3001, size: 10 }],
      spreadBps: 3.33,
      topBidDepthUsd: 3000,
      topAskDepthUsd: 30010,
      latencyMs: 15,
      timestampMs: 1_700_000_000_000,
    });
    assert.equal(res.side, 'ask');
    assert.ok(res.imbalanceRatio < -0.5);
  });

  it('handles balanced and empty books cleanly', () => {
    const empty = computeOrderBookImbalance({
      exchange: 'okx',
      market: 'SOL-USDT',
      symbol: 'SOL',
      bids: [],
      asks: [],
      spreadBps: null,
      topBidDepthUsd: 0,
      topAskDepthUsd: 0,
      latencyMs: 8,
      timestampMs: 1_700_000_000_000,
    });
    assert.equal(empty.side, 'balanced');
    assert.equal(empty.imbalanceRatio, 0);
    assert.equal(empty.totalDepthUsd, 0);
  });
});

describe('analytics: rankHyperliquidFundingExtremes', () => {
  const sample = [
    { coin: 'BTC', markPrice: 90000, oraclePrice: 90000, fundingRateHourly: 0.0001, fundingAprPercent: 87.6, openInterestUsd: 1e9, dayVolumeUsd: 2e9 },
    { coin: 'ETH', markPrice: 3000, oraclePrice: 3000, fundingRateHourly: 0.0003, fundingAprPercent: 262.8, openInterestUsd: 5e8, dayVolumeUsd: 1e9 },
    { coin: 'SOL', markPrice: 150, oraclePrice: 150, fundingRateHourly: -0.0002, fundingAprPercent: -175.2, openInterestUsd: 2e8, dayVolumeUsd: 5e8 },
    { coin: 'ILLIQUID', markPrice: 1, oraclePrice: 1, fundingRateHourly: 0.01, fundingAprPercent: 8760, openInterestUsd: 1000, dayVolumeUsd: 500 },
    { coin: 'HYPE', markPrice: 25, oraclePrice: 25, fundingRateHourly: -0.00005, fundingAprPercent: -43.8, openInterestUsd: 1e8, dayVolumeUsd: 3e8 },
  ];

  it('filters by minDayVolumeUsd and ranks positive and negative extremes', () => {
    const res = rankHyperliquidFundingExtremes(sample, { limit: 2, minDayVolumeUsd: 1_000_000 });
    assert.equal(res.evaluatedCount, 4);
    assert.deepEqual(res.topPositive.map((p) => p.coin), ['ETH', 'BTC']);
    assert.deepEqual(res.topNegative.map((p) => p.coin), ['SOL', 'HYPE']);
  });
});

describe('analytics: summariseCrossExchangeArbitrage', () => {
  it('computes median mid price and fastest venue', () => {
    const summary = summariseCrossExchangeArbitrage({
      symbol: 'BTC',
      tickers: [
        { exchange: 'hyperliquid', market: 'BTC', symbol: 'BTC', bestBid: 99990, bestAsk: 100000, midPrice: 99995, spreadBps: 1, latencyMs: 42 },
        { exchange: 'binance', market: 'BTCUSDT', symbol: 'BTC', bestBid: 100010, bestAsk: 100020, midPrice: 100015, spreadBps: 1, latencyMs: 18 },
        { exchange: 'bybit', market: 'BTCUSDT', symbol: 'BTC', bestBid: 100000, bestAsk: 100010, midPrice: 100005, spreadBps: 1, latencyMs: 25 },
      ],
      errors: [{ exchange: 'htx', message: 'timeout' }],
      bestBidExchange: 'binance',
      bestBidPrice: 100010,
      bestAskExchange: 'hyperliquid',
      bestAskPrice: 100000,
      crossExchangeSpreadBps: 1,
      fetchedAt: '2026-12-21T19:00:00.000Z',
    });

    assert.equal(summary.venueCount, 3);
    assert.equal(summary.failedCount, 1);
    assert.equal(summary.medianMidPrice, 100005);
    assert.equal(summary.fastestExchange, 'binance');
    assert.equal(summary.fastestLatencyMs, 18);
  });

  it('handles empty ticker list cleanly', () => {
    const summary = summariseCrossExchangeArbitrage({
      symbol: 'BTC',
      tickers: [],
      errors: [],
      bestBidExchange: null,
      bestBidPrice: null,
      bestAskExchange: null,
      bestAskPrice: null,
      crossExchangeSpreadBps: null,
      fetchedAt: '2026-12-21T19:00:00.000Z',
    });
    assert.equal(summary.medianMidPrice, null);
    assert.equal(summary.fastestExchange, null);
    assert.equal(summary.fastestLatencyMs, null);
  });
});

describe('validation and room naming', () => {
  it('normalizes symbols, coins, and coinRoom names', () => {
    assert.equal(validateSymbol('btc-usdt'), 'BTC');
    assert.deepEqual(validateCoins(['btc', 'ETH-PERP', 'BTC']), ['BTC', 'ETH']);
    assert.equal(coinRoom('eth-usdc'), 'coin:ETH');
  });

  it('validates exchanges, addresses, depths, limits, and volumes', () => {
    assert.equal(ALL_EXCHANGES.length, 10);
    assert.equal(validateExchange('hyperliquid'), 'hyperliquid');
    assert.equal(validateExchange('htx'), 'htx');
    assert.deepEqual(validateExchanges(['binance', 'hyperliquid', 'binance']), ['binance', 'hyperliquid']);
    assert.equal(validateDepth(10), 10);
    assert.equal(validateTopN(5), 5);
    assert.equal(validateMinVolumeUsd(1000), 1000);
    assert.equal(
      validateAddress('0xdfc24b077bc1425ad1dea75bcb6f8158e10df303'),
      '0xdfc24b077bc1425ad1dea75bcb6f8158e10df303',
    );
    assert.throws(() => validateExchange('invalid'), ValidationError);
    assert.throws(() => validateDepth(0), ValidationError);
    assert.throws(() => validateMinVolumeUsd(-1), ValidationError);
    assert.throws(() => validateTopN(99), ValidationError);
    assert.throws(() => validateAddress('0x123'), ValidationError);
  });
});

describe('Socket.IO server and client local handshake (zero external network)', () => {
  it('serves /health, emits feed:status, lists all 10 active Siebly SDKs, and rejects invalid inputs', async () => {
    const server = createCryptoFeedServer({ port: 0, host: '127.0.0.1', throttleMs: 100 });
    const { url } = await server.listen();
    const client = createCryptoFeedClient(url);

    try {
      const healthRes = await fetch(`${url}/health`);
      assert.equal(healthRes.status, 200);
      const health = await healthRes.json();
      assert.equal(health.ok, true);
      assert.equal(health.exchanges, 10);

      const statusPromise = new Promise((resolve) => {
        const off = client.onFeedStatus((status) => {
          off();
          resolve(status);
        });
      });

      await client.connect();
      const status = await statusPromise;
      assert.equal(status.streamActive, false);
      assert.equal(status.clients, 1);

      const exchanges = await client.listExchanges();
      assert.equal(exchanges.length, 10);
      assert.ok(exchanges.some((e) => e.id === 'hyperliquid' && e.sdk === '@siebly/hyperliquid-api'));
      assert.ok(exchanges.some((e) => e.id === 'htx' && e.sdk === '@siebly/htx-api'));

      await assert.rejects(() => client.getOrderBookImbalance({ exchange: 'invalid', symbol: 'BTC' }));
      await assert.rejects(() => client.getHyperliquidFundingExtremes({ limit: 0 }));
      await assert.rejects(() => client.getHyperliquidFundingExtremes({ minDayVolumeUsd: -10 }));
      await assert.rejects(() => client.getPricesSummary({ symbol: '' }));
    } finally {
      client.disconnect();
      await server.close();
    }
  });
});
