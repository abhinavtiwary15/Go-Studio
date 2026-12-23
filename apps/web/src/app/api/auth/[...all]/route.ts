import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/server/auth";
import { ensureDbReady } from "@/lib/server/db";

export const dynamic = "force-dynamic";

async function handleAuth(
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  req: Request,
) {
  await ensureDbReady();
  const handler = toNextJsHandler(getAuth());
  return handler[method](req);
}

export async function GET(req: Request) {
  return handleAuth("GET", req);
}

export async function POST(req: Request) {
  return handleAuth("POST", req);
}

export async function PATCH(req: Request) {
  return handleAuth("PATCH", req);
}

export async function PUT(req: Request) {
  return handleAuth("PUT", req);
}

export async function DELETE(req: Request) {
  return handleAuth("DELETE", req);
}
