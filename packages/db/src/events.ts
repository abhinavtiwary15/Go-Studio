import { EventEmitter } from "node:events";
import type pg from "pg";
import type { DbHandle } from "./client.js";

export type RunEventHandler = (payload: unknown) => void;

export interface RunEventBus {
  publish(channel: string, payload: unknown): Promise<void>;
  subscribe(
    channel: string,
    handler: RunEventHandler,
  ): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

const VALID_CHANNEL_RE = /^[a-zA-Z0-9_:-]{1,63}$/;

function assertValidChannel(channel: string): string {
  if (!VALID_CHANNEL_RE.test(channel)) {
    throw new Error(`Invalid event channel name: '${channel}'`);
  }
  return channel;
}

export class InMemoryRunEventBus implements RunEventBus {
  private readonly emitter = new EventEmitter();

  async publish(channel: string, payload: unknown): Promise<void> {
    assertValidChannel(channel);
    this.emitter.emit(channel, payload);
  }

  async subscribe(
    channel: string,
    handler: RunEventHandler,
  ): Promise<() => Promise<void>> {
    assertValidChannel(channel);
    this.emitter.on(channel, handler);
    return async () => {
      this.emitter.off(channel, handler);
    };
  }

  async close(): Promise<void> {
    this.emitter.removeAllListeners();
  }
}

export class PostgresRunEventBus implements RunEventBus {
  private readonly pool: pg.Pool;
  private listenerClient: pg.PoolClient | null = null;
  private readonly handlers = new Map<string, Set<RunEventHandler>>();

  constructor(pool: pg.Pool) {
    this.pool = pool;
  }

  private async ensureListener(): Promise<pg.PoolClient> {
    if (this.listenerClient) {
      return this.listenerClient;
    }
    const client = await this.pool.connect();
    client.on("notification", (msg) => {
      const set = this.handlers.get(msg.channel);
      if (!set || !msg.payload) return;
      try {
        const parsed: unknown = JSON.parse(msg.payload);
        for (const handler of set) {
          handler(parsed);
        }
      } catch {
        // Ignore malformed JSON payloads on pg_notify
      }
    });
    this.listenerClient = client;
    return client;
  }

  async publish(channel: string, payload: unknown): Promise<void> {
    assertValidChannel(channel);
    await this.pool.query("SELECT pg_notify($1, $2)", [
      channel,
      JSON.stringify(payload),
    ]);
  }

  async subscribe(
    channel: string,
    handler: RunEventHandler,
  ): Promise<() => Promise<void>> {
    assertValidChannel(channel);
    const client = await this.ensureListener();
    let set = this.handlers.get(channel);
    if (!set) {
      set = new Set<RunEventHandler>();
      this.handlers.set(channel, set);
      await client.query(`LISTEN "${channel}"`);
    }
    set.add(handler);

    return async () => {
      const current = this.handlers.get(channel);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.handlers.delete(channel);
        if (this.listenerClient) {
          await this.listenerClient.query(`UNLISTEN "${channel}"`);
        }
      }
    };
  }

  async close(): Promise<void> {
    this.handlers.clear();
    if (this.listenerClient) {
      this.listenerClient.release();
      this.listenerClient = null;
    }
  }
}

export function createRunEventBus(handle: DbHandle): RunEventBus {
  if (handle.dialect === "pg" && handle.pgPool) {
    return new PostgresRunEventBus(handle.pgPool);
  }
  return new InMemoryRunEventBus();
}
