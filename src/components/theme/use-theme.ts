"use client";

import { useSyncExternalStore } from "react";
import { parseThemeChoice, THEME_EVENT, THEME_STORAGE_KEY, type ThemeChoice } from "@/lib/theme";

function readChoice(): ThemeChoice {
  try {
    return parseThemeChoice(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system"; // storage blocked: the page follows the system
  }
}

function subscribeChoice(onChange: () => void) {
  window.addEventListener(THEME_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The stored choice ("system" when none). On the server, and before hydration, it is "system". */
export function useThemeChoice(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const choice = useSyncExternalStore(subscribeChoice, readChoice, () => "system" as const);
  const setChoice = (next: ThemeChoice) => {
    try {
      if (next === "system") window.localStorage.removeItem(THEME_STORAGE_KEY);
      else window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // storage blocked: the choice cannot be kept; nothing else to do
    }
    window.dispatchEvent(new Event(THEME_EVENT)); // THEME_SCRIPT applies it
  };
  return [choice, setChoice];
}

function subscribeDark(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

/** Whether the page is dark right now (the .dark class THEME_SCRIPT sets). "light" on the server. */
export function useResolvedTheme(): "light" | "dark" {
  return useSyncExternalStore(
    subscribeDark,
    () => (document.documentElement.classList.contains("dark") ? "dark" : "light"),
    () => "light" as const,
  );
}
