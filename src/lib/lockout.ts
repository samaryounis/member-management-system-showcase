/**
 * Login lockout rule (SPEC §13): 5 wrong passwords in a row → account locked for 15 minutes.
 * Pure so it can be unit-tested; src/server/auth-actions.ts applies the result to the database.
 */
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

export function isLocked(lockedUntil: Date | null, now: Date): boolean {
  return lockedUntil !== null && lockedUntil.getTime() > now.getTime();
}

/** State after one more wrong password. The counter restarts once the lock is set. */
export function afterFailedLogin(failedLoginCount: number, now: Date): { failedLoginCount: number; lockedUntil: Date | null } {
  const count = failedLoginCount + 1;
  if (count >= MAX_FAILED_LOGINS) {
    return { failedLoginCount: 0, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60_000) };
  }
  return { failedLoginCount: count, lockedUntil: null };
}
