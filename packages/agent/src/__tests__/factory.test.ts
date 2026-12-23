import { describe, expect, it } from "vitest";
import { createAgentGatewayFromEnv } from "../factory.js";

describe("createAgentGatewayFromEnv", () => {
  it("rejects AGENT_GATEWAY=fake in production when DEMO_MODE is not true", () => {
    expect(() =>
      createAgentGatewayFromEnv({
        nodeEnv: "production",
        mode: "fake",
        demoMode: false,
        falKey: "",
      }),
    ).toThrow(/DEMO_MODE=true/);
  });

  it("allows AGENT_GATEWAY=fake in production when DEMO_MODE=true without FAL_KEY", () => {
    const gateway = createAgentGatewayFromEnv({
      nodeEnv: "production",
      mode: "fake",
      demoMode: true,
      falKey: "",
    });
    expect(gateway.mode).toBe("fake");
  });

  it("rejects missing FAL_KEY in production when mode is unset", () => {
    expect(() =>
      createAgentGatewayFromEnv({
        nodeEnv: "production",
        mode: "",
        demoMode: false,
        falKey: "",
      }),
    ).toThrow(/FAL_KEY is required in production/);
  });

  it("rejects AGENT_GATEWAY=fal without FAL_KEY in any environment", () => {
    expect(() =>
      createAgentGatewayFromEnv({
        nodeEnv: "development",
        mode: "fal",
        falKey: "",
      }),
    ).toThrow(/requires FAL_KEY/);
  });

  it("defaults to fake gateway in development when FAL_KEY is unset", () => {
    const gateway = createAgentGatewayFromEnv({
      nodeEnv: "development",
      mode: "",
      falKey: "",
    });
    expect(gateway.mode).toBe("fake");
  });
});
