import { test } from "node:test";
import assert from "node:assert/strict";
import { afterFailedLogin, isLocked, LOCK_MINUTES, MAX_FAILED_LOGINS } from "../../src/lib/lockout";
import { isNavActive } from "../../src/lib/navigation";
import { safeNextPath } from "../../src/lib/safe-redirect";
import { changePasswordSchema, loginSchema, passwordSchema, usernameSchema } from "../../src/lib/validation/auth";

const NOW = new Date("2026-12-09T10:00:00Z");

test("lockout: 4 failures don't lock, the 5th locks for 15 minutes and resets the counter", () => {
  let state = { failedLoginCount: 0, lockedUntil: null as Date | null };
  for (let i = 1; i < MAX_FAILED_LOGINS; i++) {
    state = afterFailedLogin(state.failedLoginCount, NOW);
    assert.equal(state.lockedUntil, null);
    assert.equal(state.failedLoginCount, i);
  }
  state = afterFailedLogin(state.failedLoginCount, NOW);
  assert.equal(state.failedLoginCount, 0);
  assert.equal(state.lockedUntil?.getTime(), NOW.getTime() + LOCK_MINUTES * 60_000);
});

test("isLocked: only while lockedUntil is in the future", () => {
  assert.equal(isLocked(null, NOW), false);
  assert.equal(isLocked(new Date(NOW.getTime() + 1000), NOW), true);
  assert.equal(isLocked(new Date(NOW.getTime() - 1000), NOW), false);
  assert.equal(isLocked(NOW, NOW), false);
});

test("password policy: ≥10 chars, letters and digits, ≤72 bytes, no edge spaces", () => {
  const ok = (p: string) => passwordSchema.safeParse(p).success;
  assert.ok(ok("abcdefgh12"));
  assert.ok(ok("كلمةمرور2026")); // Arabic letters count as letters
  assert.ok(!ok("abcdefg12")); // 9 chars
  assert.ok(!ok("abcdefghij")); // no digit
  assert.ok(!ok("1234567890")); // no letter
  assert.ok(!ok(" abcdefgh12"));
  assert.ok(!ok("a1".repeat(37))); // 74 bytes
  assert.ok(!ok("ب1".repeat(25))); // 75 bytes (Arabic letters are 2 bytes)
});

test("change password: confirm must match, new must differ", () => {
  const digits = passwordSchema.safeParse("كلمةمرور١٢٣٤٥٦");
  assert.match(digits.error?.issues[0]?.message ?? "", /أرقامًا إنجليزية \(123\)/, "Arabic-Indic digits: the message says what to use");
  const base = { currentPassword: "oldpass1234", newPassword: "newpass1234", confirmPassword: "newpass1234" };
  assert.ok(changePasswordSchema.safeParse(base).success);
  const mismatch = changePasswordSchema.safeParse({ ...base, confirmPassword: "other12345a" });
  assert.equal(mismatch.success, false);
  assert.equal(mismatch.error?.issues[0]?.path[0], "confirmPassword");
  const same = changePasswordSchema.safeParse({ ...base, newPassword: "oldpass1234", confirmPassword: "oldpass1234" });
  assert.equal(same.error?.issues[0]?.path[0], "newPassword");
});

test("username: lowercased and trimmed; login schema normalizes too", () => {
  assert.equal(usernameSchema.parse("  Entry.User "), "entry.user");
  assert.ok(!usernameSchema.safeParse("أحمد").success);
  assert.equal(loginSchema.parse({ username: " ADMIN ", password: "x" }).username, "admin");
});

test("safe next path: blocks open redirects", () => {
  assert.equal(safeNextPath("/members/abc?tab=1"), "/members/abc?tab=1");
  for (const bad of ["//evil.com", "https://evil.com", "/\\evil.com", "evil", "/login", "/api/photos/x", "/a\nb", "", null, undefined]) {
    assert.equal(safeNextPath(bad as string | null | undefined), "/", String(bad));
  }
});

test("active menu item", () => {
  assert.equal(isNavActive("/", "/"), true);
  assert.equal(isNavActive("/", "/members"), false);
  assert.equal(isNavActive("/members", "/members/abc"), true);
  assert.equal(isNavActive("/members", "/membersx"), false);
});
