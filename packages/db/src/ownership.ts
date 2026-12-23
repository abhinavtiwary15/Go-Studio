import { and, eq } from "drizzle-orm";
import { DomainError } from "@repo/domain";
import type { AppDatabase } from "./client.js";
import {
  artifacts,
  conversations,
  projects,
  runs,
  worldEntities,
} from "./schema.js";

export async function getOwnedProject(
  db: AppDatabase,
  projectId: string,
  userId: string,
) {
  const [row] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
    .limit(1);
  return row ?? null;
}

export async function getOwnedConversation(
  db: AppDatabase,
  conversationId: string,
  userId: string,
) {
  const [row] = await db
    .select()
    .from(conversations)
    .where(
      and(
        eq(conversations.id, conversationId),
        eq(conversations.userId, userId),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function assertOwnedConversation(
  db: AppDatabase,
  conversationId: string,
  userId: string,
) {
  const row = await getOwnedConversation(db, conversationId, userId);
  if (!row) {
    throw new DomainError("NOT_FOUND", "Conversation not found.");
  }
  return row;
}

export async function getOwnedRun(
  db: AppDatabase,
  runId: string,
  userId: string,
) {
  const [row] = await db
    .select()
    .from(runs)
    .where(and(eq(runs.id, runId), eq(runs.userId, userId)))
    .limit(1);
  return row ?? null;
}

export async function assertOwnedRun(
  db: AppDatabase,
  runId: string,
  userId: string,
) {
  const row = await getOwnedRun(db, runId, userId);
  if (!row) {
    throw new DomainError("NOT_FOUND", "Run not found.");
  }
  return row;
}

export async function getOwnedArtifact(
  db: AppDatabase,
  artifactId: string,
  userId: string,
) {
  const [row] = await db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, artifactId), eq(artifacts.userId, userId)))
    .limit(1);
  return row ?? null;
}

export async function assertOwnedArtifact(
  db: AppDatabase,
  artifactId: string,
  userId: string,
) {
  const row = await getOwnedArtifact(db, artifactId, userId);
  if (!row) {
    throw new DomainError("NOT_FOUND", "Artifact not found.");
  }
  return row;
}

export async function getOwnedEntity(
  db: AppDatabase,
  entityId: string,
  userId: string,
) {
  const [row] = await db
    .select()
    .from(worldEntities)
    .where(
      and(eq(worldEntities.id, entityId), eq(worldEntities.userId, userId)),
    )
    .limit(1);
  return row ?? null;
}

export async function assertOwnedEntity(
  db: AppDatabase,
  entityId: string,
  userId: string,
) {
  const row = await getOwnedEntity(db, entityId, userId);
  if (!row) {
    throw new DomainError("NOT_FOUND", "Entity not found.");
  }
  return row;
}
