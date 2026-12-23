import { createDb } from "./client.js";
import { ensureSchema } from "./migrate.js";

async function main(): Promise<void> {
  const handle = createDb();
  try {
    await ensureSchema(handle);
    console.log(`[db:migrate] Schema ensured (${handle.dialect}).`);
  } finally {
    await handle.close();
  }
}

void main().catch((err: unknown) => {
  console.error("[db:migrate] Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
