import { FakeAgentGateway } from "./fake-gateway.js";
import { FalAgentGateway } from "./fal-gateway.js";
import type { AgentGateway } from "./types.js";

export interface AgentGatewayEnvOptions {
  mode?: string;
  falKey?: string;
  nodeEnv?: string;
  demoMode?: boolean;
  defaultModel?: string;
}

/**
 * Selects FakeAgentGateway or FalAgentGateway from environment variables.
 * In production (NODE_ENV=production), AGENT_GATEWAY=fake is permitted ONLY
 * when DEMO_MODE=true so a misconfigured deployment never silently serves
 * simulated results.
 */
export function createAgentGatewayFromEnv(
  options?: AgentGatewayEnvOptions,
): AgentGateway {
  const mode = (options?.mode ?? process.env.AGENT_GATEWAY ?? "").toLowerCase();
  const falKey = options?.falKey ?? process.env.FAL_KEY ?? "";
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV ?? "development";
  const demoMode = options?.demoMode ?? process.env.DEMO_MODE === "true";

  if (mode === "fake") {
    if (nodeEnv === "production" && !demoMode) {
      throw new Error(
        "AGENT_GATEWAY=fake is not allowed in production unless DEMO_MODE=true.",
      );
    }
    return new FakeAgentGateway();
  }

  if (mode === "fal") {
    if (!falKey) {
      throw new Error(
        "AGENT_GATEWAY=fal requires FAL_KEY to be set in the server environment.",
      );
    }
    return new FalAgentGateway({
      apiKey: falKey,
      defaultModel: options?.defaultModel,
    });
  }

  if (!falKey) {
    if (nodeEnv === "production") {
      throw new Error(
        "FAL_KEY is required in production unless AGENT_GATEWAY=fake and DEMO_MODE=true.",
      );
    }
    return new FakeAgentGateway();
  }

  return new FalAgentGateway({
    apiKey: falKey,
    defaultModel: options?.defaultModel,
  });
}
