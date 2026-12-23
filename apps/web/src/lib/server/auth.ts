import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { anonymous } from "better-auth/plugins";
import { DomainError } from "@repo/domain";
import {
  artifacts,
  auditLog,
  conversations,
  eq,
  guestTrials,
  inputRequests,
  messages,
  runs,
  schema,
  usageLedger,
  worldEntities,
} from "@repo/db";
import { getDb } from "./db";
import { logger } from "./logger";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  isAnonymous: boolean;
}

const DEV_FALLBACK_SECRET =
  "dev-only-insecure-secret-change-in-production-32chars";

export function getAuthSecret(): string {
  const configured = process.env.BETTER_AUTH_SECRET?.trim() ?? "";
  if (process.env.NODE_ENV === "production") {
    if (!configured || configured.length < 32) {
      throw new Error(
        "BETTER_AUTH_SECRET must be set to a value of at least 32 characters in production.",
      );
    }
    return configured;
  }
  return configured || DEV_FALLBACK_SECRET;
}

type BetterAuthInstance = ReturnType<typeof createBetterAuthInstance>;

function createBetterAuthInstance(db: ReturnType<typeof getDb>) {
  const isProd = process.env.NODE_ENV === "production";
  const secret = getAuthSecret();
  const baseURL = process.env.BETTER_AUTH_URL;
  if (isProd && !baseURL) {
    throw new Error("BETTER_AUTH_URL is required in production.");
  }

  return betterAuth({
    database: drizzleAdapter(db, {
      provider: "pg",
      usePlural: true,
      schema,
    }),
    secret,
    baseURL: baseURL || "http://localhost:3000",
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
    },
    session: {
      cookieCache: {
        enabled: true,
        maxAge: 60 * 5,
      },
    },
    advanced: {
      useSecureCookies: process.env.NODE_ENV === "production",
      defaultCookieAttributes: {
        sameSite: "lax",
        httpOnly: true,
      },
    },
    plugins: [
      anonymous({
        onLinkAccount: async ({ anonymousUser, newUser }) => {
          const fromUserId = anonymousUser.user.id;
          const toUserId = newUser.user.id;
          if (fromUserId === toUserId) return;

          await db.transaction(async (tx) => {
            await tx
              .update(conversations)
              .set({ userId: toUserId })
              .where(eq(conversations.userId, fromUserId));
            await tx
              .update(runs)
              .set({ userId: toUserId })
              .where(eq(runs.userId, fromUserId));
            await tx
              .update(messages)
              .set({ userId: toUserId })
              .where(eq(messages.userId, fromUserId));
            await tx
              .update(inputRequests)
              .set({ userId: toUserId })
              .where(eq(inputRequests.userId, fromUserId));
            await tx
              .update(artifacts)
              .set({ userId: toUserId })
              .where(eq(artifacts.userId, fromUserId));
            await tx
              .update(usageLedger)
              .set({ userId: toUserId })
              .where(eq(usageLedger.userId, fromUserId));
            await tx
              .update(auditLog)
              .set({ userId: toUserId })
              .where(eq(auditLog.userId, fromUserId));
            await tx
              .update(worldEntities)
              .set({ userId: toUserId })
              .where(eq(worldEntities.userId, fromUserId));
            await tx
              .update(guestTrials)
              .set({ claimedByUserId: toUserId, updatedAt: new Date() })
              .where(eq(guestTrials.userId, fromUserId));
          });

          logger.info({
            event: "auth.anonymous_account_linked",
            userId: toUserId,
          });
        },
      }),
      nextCookies(),
    ],
  });
}

const globalForAuth = globalThis as unknown as {
  __goStudioAuth?: BetterAuthInstance;
};

export function getAuth(): BetterAuthInstance {
  if (!globalForAuth.__goStudioAuth) {
    globalForAuth.__goStudioAuth = createBetterAuthInstance(getDb());
  }
  return globalForAuth.__goStudioAuth;
}

export async function getSessionUser(
  req: Request,
): Promise<SessionUser | null> {
  const auth = getAuth();
  const session = await auth.api.getSession({
    headers: req.headers,
  });
  if (!session?.user) {
    return null;
  }
  const userObj = session.user as {
    id: string;
    email: string;
    name: string;
    isAnonymous?: boolean | null;
  };
  return {
    id: userObj.id,
    email: userObj.email,
    name: userObj.name,
    isAnonymous: Boolean(userObj.isAnonymous),
  };
}

export async function requireSessionUser(req: Request): Promise<SessionUser> {
  const user = await getSessionUser(req);
  if (!user) {
    throw new DomainError("UNAUTHORIZED", "Authentication required.");
  }
  return user;
}

/**
 * Verifies Origin/Referer on state-changing requests to mitigate CSRF
 * in addition to SameSite=Lax cookies.
 */
export function assertSameOriginIfPresent(req: Request): void {
  const origin = req.headers.get("origin");
  if (!origin) {
    return;
  }
  const host = req.headers.get("host");
  const expectedBase = process.env.BETTER_AUTH_URL;
  try {
    const originHost = new URL(origin).host;
    if (host && originHost === host) {
      return;
    }
    if (expectedBase && new URL(expectedBase).host === originHost) {
      return;
    }
  } catch {
    // Fall through to throw
  }
  throw new DomainError("FORBIDDEN", "Cross-origin request rejected.");
}
