import type {
  ComparePricesResult,
  CrossExchangeSpreadSummary,
  HyperliquidFundingExtremes,
  HyperliquidPerp,
  ImbalanceSide,
  NormalizedOrderBook,
  OrderBookImbalance,
} from './types.js';

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function computeOrderBookImbalance(book: NormalizedOrderBook): OrderBookImbalance {
  const bidDepthUsd = book.bids.reduce((sum, level) => sum + level.price * level.size, 0);
  const askDepthUsd = book.asks.reduce((sum, level) => sum + level.price * level.size, 0);
  const totalDepthUsd = bidDepthUsd + askDepthUsd;
  const rawRatio = totalDepthUsd > 0 ? (bidDepthUsd - askDepthUsd) / totalDepthUsd : 0;
  const imbalanceRatio = roundTo(rawRatio, 4);

  let side: ImbalanceSide = 'balanced';
  if (imbalanceRatio > 0.05) {
    side = 'bid';
  } else if (imbalanceRatio < -0.05) {
    side = 'ask';
  }

  return {
    exchange: book.exchange,
    market: book.market,
    symbol: book.symbol,
    levels: Math.max(book.bids.length, book.asks.length),
    bidDepthUsd: roundTo(bidDepthUsd, 2),
    askDepthUsd: roundTo(askDepthUsd, 2),
    totalDepthUsd: roundTo(totalDepthUsd, 2),
    imbalanceRatio,
    side,
    spreadBps: book.spreadBps,
    timestampMs: book.timestampMs,
  };
}

export function rankHyperliquidFundingExtremes(
  perps: ReadonlyArray<HyperliquidPerp>,
  options: { readonly limit?: number; readonly minDayVolumeUsd?: number } = {},
): HyperliquidFundingExtremes {
  const limit = Math.max(1, Math.min(50, Math.floor(options.limit ?? 5)));
  const minDayVolumeUsd = Math.max(0, options.minDayVolumeUsd ?? 0);

  const eligible = perps.filter(
    (p) => Number.isFinite(p.fundingRateHourly) && p.dayVolumeUsd >= minDayVolumeUsd,
  );

  const topPositive = [...eligible]
    .filter((p) => p.fundingRateHourly > 0)
    .sort((a, b) => b.fundingRateHourly - a.fundingRateHourly || b.dayVolumeUsd - a.dayVolumeUsd)
    .slice(0, limit);

  const topNegative = [...eligible]
    .filter((p) => p.fundingRateHourly < 0)
    .sort((a, b) => a.fundingRateHourly - b.fundingRateHourly || b.dayVolumeUsd - a.dayVolumeUsd)
    .slice(0, limit);

  return {
    evaluatedCount: eligible.length,
    minDayVolumeUsd,
    topPositive,
    topNegative,
  };
}

export function summariseCrossExchangeArbitrage(
  result: ComparePricesResult,
): CrossExchangeSpreadSummary {
  const mids = result.tickers
    .map((t) => t.midPrice)
    .filter((m) => Number.isFinite(m) && m > 0)
    .sort((a, b) => a - b);

  let medianMidPrice: number | null = null;
  if (mids.length > 0) {
    const midIndex = Math.floor(mids.length / 2);
    const rawMedian =
      mids.length % 2 === 1
        ? mids[midIndex]!
        : (mids[midIndex - 1]! + mids[midIndex]!) / 2;
    medianMidPrice = roundTo(rawMedian, 6);
  }

  let fastestExchange = null;
  let fastestLatencyMs: number | null = null;
  for (const ticker of result.tickers) {
    if (fastestLatencyMs === null || ticker.latencyMs < fastestLatencyMs) {
      fastestLatencyMs = ticker.latencyMs;
      fastestExchange = ticker.exchange;
    }
  }

  return {
    symbol: result.symbol,
    venueCount: result.tickers.length,
    failedCount: result.errors.length,
    bestBidExchange: result.bestBidExchange,
    bestBidPrice: result.bestBidPrice,
    bestAskExchange: result.bestAskExchange,
    bestAskPrice: result.bestAskPrice,
    medianMidPrice,
    crossExchangeSpreadBps: result.crossExchangeSpreadBps,
    fastestExchange,
    fastestLatencyMs,
    fetchedAt: result.fetchedAt,
  };
}
