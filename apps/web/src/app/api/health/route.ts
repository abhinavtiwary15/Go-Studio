import { createAgentGatewayFromEnv } from "@repo/agent";
import { NextResponse } from "next/server";
import { sql } from "@repo/db";
import { ensureDbReady, getDbHandle } from "@/lib/server/db";
import { isKillSwitchActive } from "@/lib/server/budget";
import { logger } from "@/lib/server/logger";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = await ensureDbReady();
    await db.execute(sql`SELECT 1`);
    // Validate gateway configuration fails fast in production
    const gateway = createAgentGatewayFromEnv();
    const handle = getDbHandle();
    const gatewayMode = gateway.mode;
    const demoMode = process.env.DEMO_MODE === "true";
    return NextResponse.json({
      status: "ok",
      dialect: handle.dialect,
      gatewayMode,
      demoMode,
      killSwitchActive: isKillSwitchActive(),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    logger.error({
      event: "health.db_check_failed",
      error: err,
    });
    return NextResponse.json(
      { status: "error", message: "Database unavailable" },
      { status: 503 },
    );
  }
}
