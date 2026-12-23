import { z } from "zod";
import { DomainError } from "./errors.js";

export const RUN_STATES = [
  "created",
  "submitted",
  "running",
  "waiting_for_input",
  "cancelling",
  "completed",
  "incomplete",
  "failed",
  "cancelled",
] as const;

export const RunStateSchema = z.enum(RUN_STATES);
export type RunState = z.infer<typeof RunStateSchema>;

export const TERMINAL_RUN_STATES = [
  "completed",
  "incomplete",
  "failed",
  "cancelled",
] as const satisfies readonly RunState[];

export const ACTIVE_RUN_STATES = [
  "created",
  "submitted",
  "running",
  "waiting_for_input",
  "cancelling",
] as const satisfies readonly RunState[];

const TERMINAL_SET = new Set<RunState>(TERMINAL_RUN_STATES);
const ACTIVE_SET = new Set<RunState>(ACTIVE_RUN_STATES);

/**
 * Allowed run state transitions per ENGINEERING_PLAN.md Section 5:
 * created -> submitted -> running -> waiting_for_input -> cancelling -> completed | incomplete | failed | cancelled
 */
const ALLOWED_TRANSITIONS: Record<RunState, ReadonlySet<RunState>> = {
  created: new Set<RunState>(["submitted", "failed", "cancelled"]),
  submitted: new Set<RunState>([
    "running",
    "waiting_for_input",
    "cancelling",
    "completed",
    "incomplete",
    "failed",
    "cancelled",
  ]),
  running: new Set<RunState>([
    "waiting_for_input",
    "cancelling",
    "completed",
    "incomplete",
    "failed",
    "cancelled",
  ]),
  waiting_for_input: new Set<RunState>([
    "submitted",
    "running",
    "cancelling",
    "completed",
    "incomplete",
    "failed",
    "cancelled",
  ]),
  cancelling: new Set<RunState>([
    "completed",
    "incomplete",
    "failed",
    "cancelled",
  ]),
  completed: new Set<RunState>(),
  incomplete: new Set<RunState>(),
  failed: new Set<RunState>(),
  cancelled: new Set<RunState>(),
};

export function isTerminalRunState(state: RunState): boolean {
  return TERMINAL_SET.has(state);
}

export function isActiveRunState(state: RunState): boolean {
  return ACTIVE_SET.has(state);
}

export function canTransitionRunState(from: RunState, to: RunState): boolean {
  return ALLOWED_TRANSITIONS[from].has(to);
}

export function transitionRunState(from: RunState, to: RunState): RunState {
  if (!canTransitionRunState(from, to)) {
    throw new DomainError(
      "INVALID_STATE_TRANSITION",
      `Cannot transition run state from '${from}' to '${to}'.`,
      { details: { from, to } },
    );
  }
  return to;
}
