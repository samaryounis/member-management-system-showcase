import "server-only";
import { randomInt } from "node:crypto";

// No look-alike characters (0/O, 1/l/I) so a password read aloud or copied by hand works first time.
const LETTERS = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const ALL = LETTERS + DIGITS;

/**
 * One-time password for a new user or a reset (shown once to the admin, never stored in clear).
 * Format xxxx-xxxx-xxxx: 14 characters, always with letters and digits → passes the password policy.
 * ~71 bits of randomness; the user must change it at first login anyway.
 */
export function generateTempPassword(): string {
  for (;;) {
    const chars = Array.from({ length: 12 }, () => ALL[randomInt(ALL.length)]!);
    const s = chars.join("");
    if (/\d/.test(s) && /[a-z]/i.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
  }
}
