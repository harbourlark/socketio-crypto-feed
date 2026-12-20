import {
  WebsocketClient,
  type DefaultLogger,
  type WebsocketMessageEvent,
} from '@siebly/hyperliquid-api';
import type { Server } from 'socket.io';
import type {
  ClientToServerEvents,
  MidPriceUpdate,
  ServerToClientEvents,
} from './types.js';
import { normalizeBase } from './exchanges.js';

const quietLogger: DefaultLogger = {
  trace: () => {},
  info: () => {},
  error: () => {},
};

export const COIN_ROOM_PREFIX = 'coin:';

export function coinRoom(coin: string): string {
  return `${COIN_ROOM_PREFIX}${normalizeBase(coin)}`;
}

export class HyperliquidMidRelay {
  private ws: WebsocketClient | null = null;
  private starting: Promise<void> | null = null;
  private readonly latestMids = new Map<string, number>();
  private lastEmitAt = 0;

  constructor(
    private readonly io: Server<ClientToServerEvents, ServerToClientEvents>,
    private readonly throttleMs = 200,
  ) {}

  get active(): boolean {
    return this.ws !== null;
  }

  getActiveCoins(): string[] {
    const coins: string[] = [];
    for (const [room, members] of this.io.sockets.adapter.rooms) {
      if (room.startsWith(COIN_ROOM_PREFIX) && members.size > 0) {
        coins.push(room.slice(COIN_ROOM_PREFIX.length));
      }
    }
    return coins.sort();
  }

  getCachedMid(coin: string): number | undefined {
    return this.latestMids.get(normalizeBase(coin));
  }

  async ensureStarted(): Promise<void> {
    if (this.ws) return;
    if (this.starting) return this.starting;

    this.starting = (async () => {
      const client = new WebsocketClient({ connectionTimeout: 10_000 }, quietLogger);
      client.on('message', (event: WebsocketMessageEvent) => {
        if (event.channel !== 'allMids') return;
        this.handleMids(event.data.mids);
      });
      client.on('exception', () => {
        // SDK handles reconnection automatically; keep relay resilient
      });
      await client.subscribe({ type: 'allMids' });
      this.ws = client;
    })();

    try {
      await this.starting;
    } finally {
      this.starting = null;
    }
  }

  stopIfIdle(): void {
    if (this.getActiveCoins().length === 0) {
      this.stop();
    }
  }

  stop(): void {
    if (!this.ws) return;
    this.ws.removeAllListeners();
    this.ws.closeAll();
    this.ws = null;
  }

  private handleMids(mids: Record<string, string>): void {
    const now = Date.now();
    if (this.throttleMs > 0 && now - this.lastEmitAt < this.throttleMs) {
      return;
    }
    this.lastEmitAt = now;

    const activeCoins = this.getActiveCoins();
    if (activeCoins.length === 0) return;

    const updatedAt = new Date(now).toISOString();
    const updates: MidPriceUpdate[] = [];

    for (const coin of activeCoins) {
      const raw = mids[coin];
      if (!raw) continue;
      const mid = Number(raw);
      if (!Number.isFinite(mid) || mid <= 0) continue;

      this.latestMids.set(coin, mid);
      updates.push({ coin, mid });
      this.io.to(coinRoom(coin)).emit('mids:coin', { coin, mid, updatedAt });
    }

    if (updates.length > 0) {
      this.io.to('mids:all').emit('mids:update', { updatedAt, updates });
    }
  }
}
