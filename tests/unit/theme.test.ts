import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { isDark, parseThemeChoice, THEME_CHOICES, THEME_EVENT, THEME_LABELS, THEME_SCRIPT, THEME_STORAGE_KEY } from "../../src/lib/theme";

/** Runs THEME_SCRIPT against a fake page; returns the <html> classes and a way to fire the events it listens to. */
function run(stored: string | null, systemDark: boolean, storageThrows = false) {
  const classes = new Set<string>();
  const listeners: Record<string, ((e?: { key?: string }) => void)[]> = {};
  const media = { matches: systemDark, addEventListener: (_: string, f: () => void) => (listeners.media ??= []).push(f) };
  const store = new Map<string, string>(stored === null ? [] : [[THEME_STORAGE_KEY, stored]]);
  const window = {
    matchMedia: (q: string) => (assert.equal(q, "(prefers-color-scheme: dark)"), media),
    localStorage: {
      getItem: (k: string) => {
        if (storageThrows) throw new Error("blocked");
        return store.get(k) ?? null;
      },
    },
    addEventListener: (type: string, f: () => void) => (listeners[type] ??= []).push(f),
  };
  const document = { documentElement: { classList: { toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)) } } };
  vm.runInNewContext(THEME_SCRIPT, { window, document });
  return {
    dark: () => classes.has("dark"),
    setStored: (v: string | null) => void (v === null ? store.delete(THEME_STORAGE_KEY) : store.set(THEME_STORAGE_KEY, v)),
    setSystem: (d: boolean) => void (media.matches = d),
    fire: (type: string, e?: { key?: string }) => (listeners[type] ?? []).forEach((f) => f(e)),
  };
}

test("choices: light, dark, follow the system; anything else stored is «حسب الجهاز»", () => {
  assert.deepEqual([...THEME_CHOICES], ["light", "dark", "system"]);
  assert.deepEqual(THEME_CHOICES.map((c) => THEME_LABELS[c]), ["فاتح", "داكن", "حسب الجهاز"]);
  assert.equal(parseThemeChoice("dark"), "dark");
  assert.equal(parseThemeChoice("light"), "light");
  for (const v of [null, undefined, "", "system", "DARK", "blue"]) assert.equal(parseThemeChoice(v), "system");
});

test("the head script is plain text React can write as it is: no '<', nothing from outside", () => {
  assert.doesNotMatch(THEME_SCRIPT, /</);
  assert.doesNotThrow(() => new vm.Script(THEME_SCRIPT));
});

test("the head script follows the same rule as isDark, for every choice and device", () => {
  for (const stored of [null, "light", "dark", "system", "nonsense"]) {
    for (const systemDark of [false, true]) {
      assert.equal(run(stored, systemDark).dark(), isDark(parseThemeChoice(stored), systemDark), `${stored} / system dark ${systemDark}`);
    }
  }
  assert.equal(run(null, true, true).dark(), true, "storage blocked: follows the device");
  assert.equal(run(null, false, true).dark(), false);
});

test("the head script keeps the page right: device change, a choice in this tab, a choice in another tab", () => {
  const page = run(null, false);
  page.setSystem(true);
  page.fire("media");
  assert.equal(page.dark(), true, "device turned dark");
  page.setStored("light");
  page.fire(THEME_EVENT);
  assert.equal(page.dark(), false, "«فاتح» chosen in this tab");
  page.setStored("dark");
  page.fire("storage", { key: "something-else" });
  assert.equal(page.dark(), false, "another key changed: nothing to do");
  page.fire("storage", { key: THEME_STORAGE_KEY });
  assert.equal(page.dark(), true, "«داكن» chosen in another tab");
});
