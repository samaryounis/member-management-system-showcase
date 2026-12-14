"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { parseThemeChoice, THEME_CHOICES, THEME_LABELS } from "@/lib/theme";
import { useThemeChoice } from "./use-theme";

const ICONS = { light: Sun, dark: Moon, system: Monitor } as const;

/**
 * Header button: light / dark / follow the system (the default). The button's icon follows the page itself (sun or moon,
 * by CSS), so it is right from the first paint, before this component has read the stored choice.
 */
export function ThemeToggle() {
  const [choice, setChoice] = useThemeChoice();
  return (
    <DropdownMenu dir="rtl">
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`المظهر: ${THEME_LABELS[choice]}`} data-theme-toggle>
          <Sun className="h-5 w-5 dark:hidden" aria-hidden />
          <Moon className="hidden h-5 w-5 dark:block" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel>المظهر</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={choice} onValueChange={(v) => setChoice(parseThemeChoice(v))}>
          {THEME_CHOICES.map((c) => {
            const Icon = ICONS[c];
            return (
              <DropdownMenuRadioItem key={c} value={c} data-theme-choice={c}>
                {THEME_LABELS[c]}
                <Icon className="ms-auto h-4 w-4 text-muted-foreground" aria-hidden />
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
