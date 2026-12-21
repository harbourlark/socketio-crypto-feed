import type { CandleInterval } from '@siebly/hyperliquid-api';

export const ALL_EXCHANGES = [
  'hyperliquid',
  'binance',
  'bybit',
  'okx',
  'bitget',
  'kucoin',
  'gateio',
  'coinbase',
  'kraken',
  'htx',
] as const;

export type ExchangeId = (typeof ALL_EXCHANGES)[number];

export const VALID_CANDLE_INTERVALS: readonly CandleInterval[] = [
  '1m',
  '3m',
  '5m',
  '15m',
  '30m',
  '1h',
  '2h',
  '4h',
  '8h',
  '12h',
  '1d',
  '3d',
  '1w',
  '1M',
] as const;

export interface ExchangeInfo {
  readonly id: ExchangeId;
  readonly name: string;
  readonly sdk: string;
  readonly marketFormat: string;
}

export interface BookLevel {
  readonly price: number;
  readonly size: number;
}

export interface NormalizedOrderBook {
  readonly exchange: ExchangeId;
  readonly market: string;
  readonly symbol: string;
  readonly bids: ReadonlyArray<BookLevel>;
  readonly asks: ReadonlyArray<BookLevel>;
  readonly spreadBps: number | null;
  readonly topBidDepthUsd: number;
  readonly topAskDepthUsd: number;
  readonly latencyMs: number;
  readonly timestampMs: number;
}

export type ImbalanceSide = 'bid' | 'ask' | 'balanced';

export interface OrderBookImbalance {
  readonly exchange: ExchangeId;
  readonly market: string;
  readonly symbol: string;
  readonly levels: number;
  readonly bidDepthUsd: number;
  readonly askDepthUsd: number;
  readonly totalDepthUsd: number;
  readonly imbalanceRatio: number;
  readonly side: ImbalanceSide;
  readonly spreadBps: number | null;
  readonly timestampMs: number;
}

export interface ExchangeTicker {
  readonly exchange: ExchangeId;
  readonly market: string;
  readonly symbol: string;
  readonly bestBid: number;
  readonly bestAsk: number;
  readonly midPrice: number;
  readonly spreadBps: number;
  readonly latencyMs: number;
}

export interface ExchangeFailure {
  readonly exchange: ExchangeId;
  readonly message: string;
}

export interface ComparePricesRequest {
  readonly symbol: string;
  readonly exchanges?: ReadonlyArray<ExchangeId>;
  readonly timeoutMs?: number;
}

export interface ComparePricesResult {
  readonly symbol: string;
  readonly tickers: ReadonlyArray<ExchangeTicker>;
  readonly errors: ReadonlyArray<ExchangeFailure>;
  readonly bestBidExchange: ExchangeId | null;
  readonly bestBidPrice: number | null;
  readonly bestAskExchange: ExchangeId | null;
  readonly bestAskPrice: number | null;
  readonly crossExchangeSpreadBps: number | null;
  readonly fetchedAt: string;
}

export interface CrossExchangeSpreadSummary {
  readonly symbol: string;
  readonly venueCount: number;
  readonly failedCount: number;
  readonly bestBidExchange: ExchangeId | null;
  readonly bestBidPrice: number | null;
  readonly bestAskExchange: ExchangeId | null;
  readonly bestAskPrice: number | null;
  readonly medianMidPrice: number | null;
  readonly crossExchangeSpreadBps: number | null;
  readonly fastestExchange: ExchangeId | null;
  readonly fastestLatencyMs: number | null;
  readonly fetchedAt: string;
}

export interface OrderBookRequest {
  readonly exchange: ExchangeId;
  readonly symbol: string;
  readonly depth?: number;
}

export interface HyperliquidPerpsRequest {
  readonly coins?: ReadonlyArray<string>;
}

export interface HyperliquidPerp {
  readonly coin: string;
  readonly markPrice: number;
  readonly oraclePrice: number;
  readonly fundingRateHourly: number;
  readonly fundingAprPercent: number;
  readonly openInterestUsd: number;
  readonly dayVolumeUsd: number;
}

export interface HyperliquidFundingExtremesRequest {
  readonly limit?: number;
  readonly minDayVolumeUsd?: number;
}

export interface HyperliquidFundingExtremes {
  readonly evaluatedCount: number;
  readonly minDayVolumeUsd: number;
  readonly topPositive: ReadonlyArray<HyperliquidPerp>;
  readonly topNegative: ReadonlyArray<HyperliquidPerp>;
}

export interface HyperliquidCandlesRequest {
  readonly coin: string;
  readonly interval?: CandleInterval;
  readonly limit?: number;
}

export interface Candle {
  readonly openTime: number;
  readonly closeTime: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume: number;
  readonly trades: number;
}

export interface HyperliquidAccountRequest {
  readonly address: string;
}

export interface HyperliquidPosition {
  readonly coin: string;
  readonly size: number;
  readonly entryPrice: number | null;
  readonly positionValue: number;
  readonly unrealizedPnl: number;
}

export interface HyperliquidAccount {
  readonly address: string;
  readonly accountValue: number;
  readonly totalNotional: number;
  readonly withdrawable: number;
  readonly positions: ReadonlyArray<HyperliquidPosition>;
}

export interface MidPriceUpdate {
  readonly coin: string;
  readonly mid: number;
}

export interface MidPriceCoinEvent extends MidPriceUpdate {
  readonly updatedAt: string;
}

export interface MidPriceTick {
  readonly updatedAt: string;
  readonly updates: ReadonlyArray<MidPriceUpdate>;
}

export interface FeedStatusEvent {
  readonly streamActive: boolean;
  readonly subscribedCoins: ReadonlyArray<string>;
  readonly clients: number;
}

export type AckResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: string };

export interface ServerToClientEvents {
  'mids:coin': (event: MidPriceCoinEvent) => void;
  'mids:update': (tick: MidPriceTick) => void;
  'feed:status': (status: FeedStatusEvent) => void;
}

export interface ClientToServerEvents {
  'exchanges:list': (ack: (res: AckResult<ReadonlyArray<ExchangeInfo>>) => void) => void;
  'prices:compare': (
    req: ComparePricesRequest,
    ack: (res: AckResult<ComparePricesResult>) => void,
  ) => void;
  'prices:summary': (
    req: ComparePricesRequest,
    ack: (res: AckResult<CrossExchangeSpreadSummary>) => void,
  ) => void;
  'orderbook:get': (
    req: OrderBookRequest,
    ack: (res: AckResult<NormalizedOrderBook>) => void,
  ) => void;
  'orderbook:imbalance': (
    req: OrderBookRequest,
    ack: (res: AckResult<OrderBookImbalance>) => void,
  ) => void;
  'hyperliquid:perps': (
    req: HyperliquidPerpsRequest,
    ack: (res: AckResult<ReadonlyArray<HyperliquidPerp>>) => void,
  ) => void;
  'hyperliquid:funding-extremes': (
    req: HyperliquidFundingExtremesRequest,
    ack: (res: AckResult<HyperliquidFundingExtremes>) => void,
  ) => void;
  'hyperliquid:candles': (
    req: HyperliquidCandlesRequest,
    ack: (res: AckResult<ReadonlyArray<Candle>>) => void,
  ) => void;
  'hyperliquid:account': (
    req: HyperliquidAccountRequest,
    ack: (res: AckResult<HyperliquidAccount>) => void,
  ) => void;
  'mids:subscribe': (
    coins: ReadonlyArray<string>,
    ack?: (res: AckResult<{ readonly subscribed: ReadonlyArray<string> }>) => void,
  ) => void;
  'mids:unsubscribe': (
    coins: ReadonlyArray<string>,
    ack?: (res: AckResult<{ readonly unsubscribed: ReadonlyArray<string> }>) => void,
  ) => void;
}
