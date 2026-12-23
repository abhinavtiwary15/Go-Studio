import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type {
  AgentAnswer,
  AgentInputRequest,
  AgentSnapshot,
  CreateRunRequest,
  RunState,
  WorldEntityType,
} from "@repo/domain";

// --- Better Auth tables ---

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  isAnonymous: boolean("is_anonymous").notNull().default(false),
  image: text("image"),
  budgetLimitNanoUsd: bigint("budget_limit_nano_usd", { mode: "number" })
    .notNull()
    .default(5_000_000_000), // $5.00 default
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("accounts_user_id_idx").on(table.userId)],
);

export const verifications = pgTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

// --- Application tables ---

export const projects = pgTable(
  "projects",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("#6366f1"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("projects_user_id_idx").on(table.userId)],
);

export const conversations = pgTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: text("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    title: text("title"),
    falConversationId: text("fal_conversation_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("conversations_user_id_idx").on(table.userId),
    index("conversations_project_id_idx").on(table.projectId),
  ],
);

export const runs = pgTable(
  "runs",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull(),
    sequenceNumber: integer("sequence_number").notNull().default(0),
    requestBody: jsonb("request_body").$type<CreateRunRequest>().notNull(),
    falResponseId: text("fal_response_id"),
    state: text("state").$type<RunState>().notNull().default("created"),
    errorMessage: text("error_message"),
    snapshot: jsonb("snapshot").$type<AgentSnapshot>(),
    reservedNanoUsd: bigint("reserved_nano_usd", { mode: "number" })
      .notNull()
      .default(0),
    settledNanoUsd: bigint("settled_nano_usd", { mode: "number" })
      .notNull()
      .default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("runs_conversation_idempotency_idx").on(
      table.conversationId,
      table.idempotencyKey,
    ),
    uniqueIndex("runs_one_active_per_conversation_idx")
      .on(table.conversationId)
      .where(
        sql`${table.state} IN ('created', 'submitted', 'running', 'waiting_for_input', 'cancelling')`,
      ),
    index("runs_user_id_idx").on(table.userId),
    index("runs_state_idx").on(table.state),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    runId: text("run_id").references(() => runs.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<"user" | "assistant" | "system">().notNull(),
    content: jsonb("content").$type<Record<string, unknown>>().notNull(),
    sequenceNumber: integer("sequence_number").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("messages_conversation_id_idx").on(table.conversationId),
    index("messages_run_id_idx").on(table.runId),
  ],
);

export const inputRequests = pgTable(
  "input_requests",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    falInputRequestId: text("fal_input_request_id").notNull(),
    kind: text("kind").$type<"clarification" | "approval">().notNull(),
    status: text("status")
      .$type<"pending" | "answered" | "rejected" | "expired" | "cancelled">()
      .notNull()
      .default("pending"),
    prompt: text("prompt").notNull(),
    payload: jsonb("payload").$type<AgentInputRequest>().notNull(),
    answer: jsonb("answer").$type<AgentAnswer>(),
    idempotencyKey: text("idempotency_key"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("input_requests_run_fal_id_idx").on(
      table.runId,
      table.falInputRequestId,
    ),
    index("input_requests_run_id_idx").on(table.runId),
    index("input_requests_user_id_idx").on(table.userId),
  ],
);

export const artifacts = pgTable(
  "artifacts",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    parentArtifactId: text("parent_artifact_id"),
    falArtifactId: text("fal_artifact_id").notNull(),
    kind: text("kind")
      .$type<"media" | "file" | "data" | "composition">()
      .notNull()
      .default("media"),
    mediaType: text("media_type").$type<"image" | "video" | "audio" | "3d">(),
    storageKey: text("storage_key"),
    sourceUrl: text("source_url"),
    mimeType: text("mime_type"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("artifacts_run_id_idx").on(table.runId),
    index("artifacts_conversation_id_idx").on(table.conversationId),
    index("artifacts_user_id_idx").on(table.userId),
  ],
);

export const worldEntities = pgTable(
  "world_entities",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: text("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    type: text("type").$type<WorldEntityType>().notNull(),
    name: text("name").notNull(),
    handle: text("handle").notNull(),
    description: text("description"),
    falLibraryId: text("fal_library_id"),
    referenceArtifactId: text("reference_artifact_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("world_entities_user_handle_idx").on(table.userId, table.handle),
    index("world_entities_user_id_idx").on(table.userId),
  ],
);

export const usageLedger = pgTable(
  "usage_ledger",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    runId: text("run_id").references(() => runs.id, { onDelete: "set null" }),
    conversationId: text("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    entryType: text("entry_type")
      .$type<"reserve" | "settle" | "release" | "adjustment">()
      .notNull(),
    reservedNanoUsd: bigint("reserved_nano_usd", { mode: "number" })
      .notNull()
      .default(0),
    settledNanoUsd: bigint("settled_nano_usd", { mode: "number" })
      .notNull()
      .default(0),
    releasedNanoUsd: bigint("released_nano_usd", { mode: "number" })
      .notNull()
      .default(0),
    unpricedRequestCount: integer("unpriced_request_count")
      .notNull()
      .default(0),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("usage_ledger_user_id_idx").on(table.userId),
    index("usage_ledger_run_id_idx").on(table.runId),
  ],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("audit_log_user_id_idx").on(table.userId),
    index("audit_log_action_idx").on(table.action),
  ],
);

export const guestTrials = pgTable("guest_trials", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  attemptsUsed: integer("attempts_used").notNull().default(0),
  successfulTrials: integer("successful_trials").notNull().default(0),
  activeTrialRunId: text("active_trial_run_id"),
  claimedByUserId: text("claimed_by_user_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
});

export const guestRateEvents = pgTable(
  "guest_rate_events",
  {
    id: text("id").primaryKey(),
    ipHash: text("ip_hash").notNull(),
    dayKey: text("day_key").notNull(),
    eventType: text("event_type").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("guest_rate_events_ip_created_idx").on(table.ipHash, table.createdAt),
    index("guest_rate_events_day_type_idx").on(table.dayKey, table.eventType),
  ],
);

export const schema = {
  users,
  sessions,
  accounts,
  verifications,
  projects,
  conversations,
  runs,
  messages,
  inputRequests,
  artifacts,
  worldEntities,
  usageLedger,
  auditLog,
  guestTrials,
  guestRateEvents,
};
