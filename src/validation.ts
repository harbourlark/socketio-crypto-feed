import type { CandleInterval } from '@siebly/hyperliquid-api';
import {
  ALL_EXCHANGES,
  VALID_CANDLE_INTERVALS,
  type ExchangeId,
} from './types.js';

export class ValidationError extends Error {
  readonly code = 'VALIDATION_ERROR';

  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

const VALID_EXCHANGE_SET = new Set<string>(ALL_EXCHANGES);
const VALID_INTERVAL_SET = new Set<string>(VALID_CANDLE_INTERVALS);
const SYMBOL_RE = /^[A-Z0-9]{1,20}$/;
const ETH_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

export function normalizeBase(symbol: string): string {
  return symbol
    .trim()
    .toUpperCase()
    .replace(/[-/_]?(USDT|USDC|USD|PERP)$/, '');
}

export function isExchangeId(value: string): value is ExchangeId {
  return VALID_EXCHANGE_SET.has(value);
}

export function isCandleInterval(value: string): value is CandleInterval {
  return VALID_INTERVAL_SET.has(value);
}

export function validateSymbol(raw: unknown, field = 'symbol'): string {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new ValidationError(`${field} is required`);
  }
  const normalized = normalizeBase(raw);
  if (!SYMBOL_RE.test(normalized)) {
    throw new ValidationError(
      `Invalid ${field}: "${raw.trim()}" (expected 1-20 alphanumeric characters, e.g. BTC or ETH)`,
    );
  }
  return normalized;
}

export function validateCoins(
  raw: unknown,
  options: { readonly allowEmpty?: boolean; readonly field?: string } = {},
): string[] {
  const field = options.field ?? 'coins';
  if (!Array.isArray(raw)) {
    throw new ValidationError(`${field} must be an array of coin symbols`);
  }
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const coin = validateSymbol(item, field);
    if (!seen.has(coin)) {
      seen.add(coin);
      deduped.push(coin);
    }
  }
  if (!options.allowEmpty && deduped.length === 0) {
    throw new ValidationError(`At least one coin symbol is required in ${field}`);
  }
  return deduped;
}

export function validateExchange(raw: unknown): ExchangeId {
  if (typeof raw !== 'string' || !isExchangeId(raw)) {
    throw new ValidationError(
      `Unsupported exchange: ${String(raw)} (expected one of: ${ALL_EXCHANGES.join(', ')})`,
    );
  }
  return raw;
}

export function validateExchanges(raw: unknown): ExchangeId[] {
  if (raw === undefined) {
    return [...ALL_EXCHANGES];
  }
  if (!Array.isArray(raw)) {
    throw new ValidationError('exchanges must be an array of exchange IDs');
  }
  const deduped: ExchangeId[] = [];
  const seen = new Set<ExchangeId>();
  for (const item of raw) {
    const id = validateExchange(item);
    if (!seen.has(id)) {
      seen.add(id);
      deduped.push(id);
    }
  }
  if (deduped.length === 0) {
    throw new ValidationError('exchanges must contain at least one exchange ID');
  }
  return deduped;
}

export function validateDepth(raw: unknown, fallback = 10): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 50) {
    throw new ValidationError('depth must be an integer between 1 and 50');
  }
  return raw;
}

export function validateInterval(raw: unknown, fallback: CandleInterval = '1h'): CandleInterval {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string' || !isCandleInterval(raw)) {
    throw new ValidationError(
      `Unsupported candle interval: ${String(raw)} (expected one of: ${VALID_CANDLE_INTERVALS.join(', ')})`,
    );
  }
  return raw;
}

export function validateLimit(raw: unknown, fallback = 24): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 500) {
    throw new ValidationError('limit must be an integer between 1 and 500');
  }
  return raw;
}

export function validateTimeoutMs(raw: unknown, fallback = 8_000): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 500 || raw > 60_000) {
    throw new ValidationError('timeoutMs must be a number between 500 and 60000');
  }
  return Math.round(raw);
}

export function validateAddress(raw: unknown): string {
  if (typeof raw !== 'string' || !ETH_ADDRESS_RE.test(raw.trim())) {
    throw new ValidationError('Invalid Ethereum address (expected 0x followed by 40 hex characters)');
  }
  return raw.trim();
}

export function validatePort(raw: unknown, fallback = 3100): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > 65_535) {
    throw new ValidationError('port must be an integer between 0 and 65535');
  }
  return raw;
}

export function validateThrottleMs(raw: unknown, fallback = 200): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > 60_000) {
    throw new ValidationError('throttleMs must be a number between 0 and 60000');
  }
  return Math.round(raw);
}

export function validateMinVolumeUsd(raw: unknown, fallback = 0): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
    throw new ValidationError('minDayVolumeUsd must be a non-negative finite number');
  }
  return raw;
}

export function validateTopN(raw: unknown, fallback = 5, max = 50): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > max) {
    throw new ValidationError(`limit must be an integer between 1 and ${max}`);
  }
  return raw;
}
