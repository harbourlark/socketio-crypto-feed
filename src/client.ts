import { io, type Socket } from 'socket.io-client';
import type {
  AckResult,
  Candle,
  ClientToServerEvents,
  ComparePricesRequest,
  ComparePricesResult,
  CrossExchangeSpreadSummary,
  ExchangeInfo,
  FeedStatusEvent,
  HyperliquidAccount,
  HyperliquidCandlesRequest,
  HyperliquidFundingExtremes,
  HyperliquidFundingExtremesRequest,
  HyperliquidPerp,
  HyperliquidPerpsRequest,
  MidPriceCoinEvent,
  MidPriceTick,
  NormalizedOrderBook,
  OrderBookImbalance,
  OrderBookRequest,
  ServerToClientEvents,
} from './types.js';

export type CryptoFeedSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface CryptoFeedClient {
  readonly socket: CryptoFeedSocket;
  readonly connect: () => Promise<void>;
  readonly disconnect: () => void;
  readonly listExchanges: () => Promise<ReadonlyArray<ExchangeInfo>>;
  readonly comparePrices: (req: ComparePricesRequest) => Promise<ComparePricesResult>;
  readonly getPricesSummary: (req: ComparePricesRequest) => Promise<CrossExchangeSpreadSummary>;
  readonly getOrderBook: (req: OrderBookRequest) => Promise<NormalizedOrderBook>;
  readonly getOrderBookImbalance: (req: OrderBookRequest) => Promise<OrderBookImbalance>;
  readonly getHyperliquidPerps: (
    req?: HyperliquidPerpsRequest,
  ) => Promise<ReadonlyArray<HyperliquidPerp>>;
  readonly getHyperliquidFundingExtremes: (
    req?: HyperliquidFundingExtremesRequest,
  ) => Promise<HyperliquidFundingExtremes>;
  readonly getHyperliquidCandles: (
    req: HyperliquidCandlesRequest,
  ) => Promise<ReadonlyArray<Candle>>;
  readonly getHyperliquidAccount: (address: string) => Promise<HyperliquidAccount>;
  readonly subscribeMids: (coins: ReadonlyArray<string>) => Promise<ReadonlyArray<string>>;
  readonly unsubscribeMids: (coins: ReadonlyArray<string>) => Promise<ReadonlyArray<string>>;
  readonly onMidCoin: (handler: (event: MidPriceCoinEvent) => void) => () => void;
  readonly onMidUpdate: (handler: (tick: MidPriceTick) => void) => () => void;
  readonly onFeedStatus: (handler: (status: FeedStatusEvent) => void) => () => void;
}

function unwrapAck<T>(res: AckResult<T>): T {
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.data;
}

export function createCryptoFeedClient(url: string): CryptoFeedClient {
  const socket: CryptoFeedSocket = io(url, {
    autoConnect: false,
    transports: ['websocket', 'polling'],
  });

  const connect = (): Promise<void> =>
    new Promise((resolve, reject) => {
      if (socket.connected) {
        resolve();
        return;
      }
      const onConnect = () => {
        socket.off('connect_error', onError);
        resolve();
      };
      const onError = (err: Error) => {
        socket.off('connect', onConnect);
        reject(err);
      };
      socket.once('connect', onConnect);
      socket.once('connect_error', onError);
      socket.connect();
    });

  return {
    socket,
    connect,
    disconnect: () => {
      socket.disconnect();
    },
    listExchanges: () =>
      new Promise((resolve, reject) => {
        socket.emit('exchanges:list', (res) => {
          try {
            resolve(unwrapAck(res));
          } catch (err) {
            reject(err);
          }
        });
      }),
    comparePrices: (req) =>
      new Promise((resolve, reject) => {
        socket.emit('prices:compare', req, (res) => {
          try {
            resolve(unwrapAck(res));
          } catch (err) {
            reject(err);
          }
        });
      }),
    getPricesSummary: (req) =>
      new Promise((resolve, reject) => {
        socket.emit('prices:summary', req, (res) => {
          try {
            resolve(unwrapAck(res));
          } catch (err) {
            reject(err);
          }
        });
      }),
    getOrderBook: (req) =>
      new Promise((resolve, reject) => {
        socket.emit('orderbook:get', req, (res) => {
          try {
            resolve(unwrapAck(res));
          } catch (err) {
            reject(err);
          }
        });
      }),
    getOrderBookImbalance: (req) =>
      new Promise((resolve, reject) => {
        socket.emit('orderbook:imbalance', req, (res) => {
          try {
            resolve(unwrapAck(res));
          } catch (err) {
            reject(err);
          }
        });
      }),
    getHyperliquidPerps: (req = {}) =>
      new Promise((resolve, reject) => {
        socket.emit('hyperliquid:perps', req, (res) => {
          try {
            resolve(unwrapAck(res));
          } catch (err) {
            reject(err);
          }
        });
      }),
    getHyperliquidFundingExtremes: (req = {}) =>
      new Promise((resolve, reject) => {
        socket.emit('hyperliquid:funding-extremes', req, (res) => {
          try {
            resolve(unwrapAck(res));
          } catch (err) {
            reject(err);
          }
        });
      }),
    getHyperliquidCandles: (req) =>
      new Promise((resolve, reject) => {
        socket.emit('hyperliquid:candles', req, (res) => {
          try {
            resolve(unwrapAck(res));
          } catch (err) {
            reject(err);
          }
        });
      }),
    getHyperliquidAccount: (address) =>
      new Promise((resolve, reject) => {
        socket.emit('hyperliquid:account', { address }, (res) => {
          try {
            resolve(unwrapAck(res));
          } catch (err) {
            reject(err);
          }
        });
      }),
    subscribeMids: (coins) =>
      new Promise((resolve, reject) => {
        socket.emit('mids:subscribe', coins, (res) => {
          try {
            resolve(unwrapAck(res).subscribed);
          } catch (err) {
            reject(err);
          }
        });
      }),
    unsubscribeMids: (coins) =>
      new Promise((resolve, reject) => {
        socket.emit('mids:unsubscribe', coins, (res) => {
          try {
            resolve(unwrapAck(res).unsubscribed);
          } catch (err) {
            reject(err);
          }
        });
      }),
    onMidCoin: (handler) => {
      socket.on('mids:coin', handler);
      return () => {
        socket.off('mids:coin', handler);
      };
    },
    onMidUpdate: (handler) => {
      socket.on('mids:update', handler);
      return () => {
        socket.off('mids:update', handler);
      };
    },
    onFeedStatus: (handler) => {
      socket.on('feed:status', handler);
      return () => {
        socket.off('feed:status', handler);
      };
    },
  };
}
