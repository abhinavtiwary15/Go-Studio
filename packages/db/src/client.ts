import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzleNodePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import pg from "pg";
import { schema } from "./schema.js";

const { Pool } = pg;

export type DbDialect = "pg" | "pglite";
export type AppDatabase = NodePgDatabase<typeof schema>;

export interface DbHandle {
  db: AppDatabase;
  dialect: DbDialect;
  url: string;
  pgPool?: pg.Pool;
  executeSql: (sqlText: string) => Promise<void>;
  close: () => Promise<void>;
}

const DEFAULT_DEV_DATABASE_URL = "pglite://./.data/pglite";

export function resolveDatabaseUrl(explicitUrl?: string): string {
  const url = explicitUrl ?? process.env.DATABASE_URL;
  if (!url) {
    if (
      process.env.NODE_ENV === "production" &&
      process.env.ALLOW_PGLITE_IN_PROD !== "true"
    ) {
      throw new Error(
        "DATABASE_URL is required in production (expected postgres:// or postgresql://).",
      );
    }
    return DEFAULT_DEV_DATABASE_URL;
  }
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ALLOW_PGLITE_IN_PROD !== "true" &&
    !url.startsWith("postgres://") &&
    !url.startsWith("postgresql://")
  ) {
    throw new Error(
      `DATABASE_URL must be postgres:// or postgresql:// in production (got '${url.split("://")[0]}://'). Set ALLOW_PGLITE_IN_PROD=true only for local testing.`,
    );
  }
  return url;
}

export function createDb(explicitUrl?: string): DbHandle {
  const url = resolveDatabaseUrl(explicitUrl);

  if (url.startsWith("postgres://") || url.startsWith("postgresql://")) {
    const pool = new Pool({ connectionString: url });
    const db = drizzleNodePg(pool, { schema });
    return {
      db,
      dialect: "pg",
      url,
      pgPool: pool,
      executeSql: async (sqlText: string) => {
        await pool.query(sqlText);
      },
      close: async () => {
        await pool.end();
      },
    };
  }

  if (url.startsWith("memory://")) {
    const client = new PGlite();
    const db = drizzlePglite(client, { schema }) as unknown as AppDatabase;
    return {
      db,
      dialect: "pglite",
      url,
      executeSql: async (sqlText: string) => {
        await client.exec(sqlText);
      },
      close: async () => {
        await client.close();
      },
    };
  }

  if (url.startsWith("pglite://")) {
    const dataDir = url.slice("pglite://".length) || "./.data/pglite";
    const resolvedDir = path.resolve(dataDir);
    fs.mkdirSync(resolvedDir, { recursive: true });
    const client = new PGlite(resolvedDir);
    const db = drizzlePglite(client, { schema }) as unknown as AppDatabase;
    return {
      db,
      dialect: "pglite",
      url,
      executeSql: async (sqlText: string) => {
        await client.exec(sqlText);
      },
      close: async () => {
        await client.close();
      },
    };
  }

  throw new Error(
    `Unsupported DATABASE_URL scheme: '${url}'. Expected postgres://, postgresql://, pglite://, or memory://.`,
  );
}
