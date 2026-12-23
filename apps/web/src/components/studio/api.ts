import type {
  CancelRunResponse,
  ConversationResponse,
  CreateRunRequest,
  CreateRunResponse,
  SubmitAnswerRequest,
  SubmitAnswerResponse,
  UploadResponse,
} from "@repo/domain";
import type { ArtifactRecord, ConversationDetail, SessionUser, UsageSummary } from "./types";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(
  input: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(input, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
      message?: string;
    } | null;
    throw new ApiClientError(
      body?.error?.message ??
        body?.message ??
        `Request failed (${response.status})`,
      response.status,
      body?.error?.code,
    );
  }

  return (await response.json()) as T;
}

export async function fetchSession(): Promise<SessionUser | null> {
  const response = await fetch("/api/auth/get-session", {
    credentials: "include",
  });
  if (!response.ok) return null;
  const data = (await response.json().catch(() => null)) as {
    user?: SessionUser | null;
  } | null;
  return data?.user ?? null;
}

export async function signOut(): Promise<void> {
  await fetch("/api/auth/sign-out", {
    method: "POST",
    credentials: "include",
  });
}

export async function fetchConversations(): Promise<ConversationResponse[]> {
  const data = await requestJson<{ conversations: ConversationResponse[] }>(
    "/api/conversations",
  );
  return data.conversations;
}

export async function createConversation(
  title?: string,
): Promise<ConversationResponse> {
  return requestJson<ConversationResponse>("/api/conversations", {
    method: "POST",
    body: JSON.stringify(title ? { title } : {}),
  });
}

export async function fetchConversationDetail(
  conversationId: string,
): Promise<ConversationDetail> {
  return requestJson<ConversationDetail>(
    `/api/conversations/${encodeURIComponent(conversationId)}`,
  );
}

export async function createRun(
  conversationId: string,
  body: CreateRunRequest,
): Promise<CreateRunResponse> {
  return requestJson<CreateRunResponse>(
    `/api/conversations/${encodeURIComponent(conversationId)}/runs`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export async function submitAnswer(
  runId: string,
  body: SubmitAnswerRequest,
): Promise<SubmitAnswerResponse> {
  return requestJson<SubmitAnswerResponse>(
    `/api/runs/${encodeURIComponent(runId)}/answers`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export async function cancelRun(
  runId: string,
  reason?: string,
): Promise<CancelRunResponse> {
  return requestJson<CancelRunResponse>(
    `/api/runs/${encodeURIComponent(runId)}/cancel`,
    {
      method: "POST",
      body: JSON.stringify(reason ? { reason } : {}),
    },
  );
}

export async function retryRun(runId: string): Promise<CreateRunResponse> {
  return requestJson<CreateRunResponse>(
    `/api/runs/${encodeURIComponent(runId)}/retry`,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}

export async function uploadFile(file: File): Promise<UploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return requestJson<UploadResponse>("/api/uploads", {
    method: "POST",
    body: formData,
  });
}

export async function fetchUsage(): Promise<UsageSummary> {
  return requestJson<UsageSummary>("/api/usage");
}

export async function fetchArtifacts(): Promise<ArtifactRecord[]> {
  const data = await requestJson<{ artifacts: ArtifactRecord[] }>(
    "/api/artifacts",
  );
  return data.artifacts;
}
