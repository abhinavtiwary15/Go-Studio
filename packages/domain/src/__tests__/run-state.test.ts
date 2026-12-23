import { describe, expect, it } from "vitest";
import {
  ACTIVE_RUN_STATES,
  RUN_STATES,
  TERMINAL_RUN_STATES,
  canTransitionRunState,
  isActiveRunState,
  isTerminalRunState,
  transitionRunState,
  DomainError,
  type RunState,
} from "../index.js";

describe("run-state machine", () => {
  it("partitions all states into active or terminal", () => {
    for (const state of RUN_STATES) {
      expect(isActiveRunState(state) !== isTerminalRunState(state)).toBe(true);
    }
    expect(ACTIVE_RUN_STATES.length + TERMINAL_RUN_STATES.length).toBe(
      RUN_STATES.length,
    );
  });

  it("allows valid forward lifecycle transitions", () => {
    const validPaths: Array<[RunState, RunState]> = [
      ["created", "submitted"],
      ["created", "failed"],
      ["created", "cancelled"],
      ["submitted", "running"],
      ["submitted", "waiting_for_input"],
      ["submitted", "cancelling"],
      ["submitted", "completed"],
      ["running", "waiting_for_input"],
      ["running", "cancelling"],
      ["running", "completed"],
      ["running", "incomplete"],
      ["running", "failed"],
      ["waiting_for_input", "submitted"],
      ["waiting_for_input", "running"],
      ["waiting_for_input", "cancelling"],
      ["waiting_for_input", "cancelled"],
      ["cancelling", "cancelled"],
      ["cancelling", "completed"],
      ["cancelling", "incomplete"],
      ["cancelling", "failed"],
    ];

    for (const [from, to] of validPaths) {
      expect(canTransitionRunState(from, to)).toBe(true);
      expect(transitionRunState(from, to)).toBe(to);
    }
  });

  it("disallows transitions out of terminal states", () => {
    for (const terminal of TERMINAL_RUN_STATES) {
      for (const target of RUN_STATES) {
        expect(canTransitionRunState(terminal, target)).toBe(false);
        expect(() => transitionRunState(terminal, target)).toThrowError(
          DomainError,
        );
      }
    }
  });

  it("disallows backward or self transitions", () => {
    const invalidPaths: Array<[RunState, RunState]> = [
      ["created", "created"],
      ["created", "running"],
      ["created", "waiting_for_input"],
      ["created", "completed"],
      ["running", "created"],
      ["running", "submitted"],
      ["running", "running"],
      ["cancelling", "running"],
      ["cancelling", "waiting_for_input"],
    ];

    for (const [from, to] of invalidPaths) {
      expect(canTransitionRunState(from, to)).toBe(false);
      try {
        transitionRunState(from, to);
        expect.unreachable(`Expected ${from} -> ${to} to throw`);
      } catch (err) {
        expect(err).toBeInstanceOf(DomainError);
        expect((err as DomainError).code).toBe("INVALID_STATE_TRANSITION");
      }
    }
  });
});
