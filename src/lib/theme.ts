/**
 * Light / dark / follow the system (owner's request, 2026-12-13). The choice is kept per browser in localStorage; no choice
 * means "follow the system". THEME_SCRIPT runs in <head> before the first paint (root layout, with the request's CSP nonce),
 * so a page never shows the wrong theme first. It is the only code that sets the .dark class: the header toggle stores the
 * choice and fires THEME_EVENT, and the script applies it, here and in the browser's other tabs (the "storage" event).
 * The dark colours apply on screen only: print is always light (globals.css).
 */
export const THEME_STORAGE_KEY = "theme";
export const THEME_EVENT = "app-theme-change";

export const THEME_CHOICES = ["light", "dark", "system"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

export const THEME_LABELS: Readonly<Record<ThemeChoice, string>> = {
  light: "فاتح",
  dark: "داكن",
  system: "حسب الجهاز",
};

/** What is stored, read safely: anything else (or nothing) is "system". */
export function parseThemeChoice(value: string | null | undefined): ThemeChoice {
  return value === "light" || value === "dark" ? value : "system";
}

/** Dark is used for a "dark" choice, or for "system" when the device prefers dark. */
export function isDark(choice: ThemeChoice, systemPrefersDark: boolean): boolean {
  return choice === "dark" || (choice === "system" && systemPrefersDark);
}

/** Plain ES5 with no outside names: it runs before anything else on the page. Same rule as isDark. */
export const THEME_SCRIPT = `(function(){var d=document.documentElement,m=window.matchMedia("(prefers-color-scheme: dark)");function a(){var t=null;try{t=window.localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})}catch(e){}d.classList.toggle("dark",t==="dark"||(t!=="light"&&m.matches))}a();m.addEventListener("change",a);window.addEventListener(${JSON.stringify(THEME_EVENT)},a);window.addEventListener("storage",function(e){if(e.key===${JSON.stringify(THEME_STORAGE_KEY)})a()})})();`;
