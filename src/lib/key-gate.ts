/**
 * Key gate (IMPLEMENTATION_PLAN Phase 12 B). Inside the app server, the encryption keys may only be used after the start-up
 * key check has passed (src/server/startup-check.ts), so nothing is ever encrypted or hashed with keys that are not this
 * database's, not even in the seconds before PostgreSQL answers at Windows logon.
 * Outside the app server (scripts, seed, tests) the state is never set and the gate is open.
 * Kept on globalThis: the server bundles may hold more than one copy of this module.
 */
const STATE = Symbol.for("asyut-members.keyCheckState");
type State = "pending" | "ok";
const store = globalThis as unknown as Record<symbol, State | undefined>;

export class KeysNotVerifiedError extends Error {
  constructor() {
    super("The encryption keys are not verified yet (start-up key check)");
  }
}

export function setKeyCheckState(state: State): void {
  store[STATE] = state;
}

export function keyCheckState(): State | undefined {
  return store[STATE];
}

export function assertKeysVerified(): void {
  if (store[STATE] === "pending") throw new KeysNotVerifiedError();
}
