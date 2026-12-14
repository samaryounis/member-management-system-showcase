import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

const config: Config = {
  // `dark:` = the .dark class on <html> (src/lib/theme.ts), on screen only (print is always light), and never inside a
  // .theme-light part (the print sheets).
  darkMode: ["variant", "@media screen { &:is(.dark *):not(.theme-light, .theme-light *) }"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    container: {
      center: true,
      padding: "1.5rem",
      screens: { "2xl": "1400px" },
    },
    extend: {
      fontFamily: {
        sans: ["var(--font-cairo)", "system-ui", "sans-serif"],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          hover: "hsl(var(--primary-hover))",
          soft: "hsl(var(--primary-soft))",
          foreground: "hsl(var(--primary-foreground))",
          /** red for text and thin lines: the red in light mode, a light red in dark mode */
          text: "hsl(var(--primary-text))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        // SPEC §3: white sidebar, red primary, gold + green accents
        sidebar: {
          DEFAULT: "hsl(var(--sidebar))",
          foreground: "hsl(var(--sidebar-foreground))",
          muted: "hsl(var(--sidebar-muted))",
          border: "hsl(var(--sidebar-border))",
          hover: "hsl(var(--sidebar-hover))",
          active: "hsl(var(--sidebar-active))",
          "active-foreground": "hsl(var(--sidebar-active-foreground))",
        },
        brand: {
          gold: "hsl(var(--brand-gold))",
          "gold-text": "hsl(var(--brand-gold-text))",
          "gold-soft": "hsl(var(--brand-gold-soft))",
          green: "hsl(var(--brand-green))",
          "green-soft": "hsl(var(--brand-green-soft))",
          gray: "hsl(var(--brand-gray))",
          "gray-soft": "hsl(var(--brand-gray-soft))",
          "gray-text": "hsl(var(--brand-gray-text))",
        },
        chart: {
          1: "hsl(var(--chart-1))",
          2: "hsl(var(--chart-2))",
          3: "hsl(var(--chart-3))",
          4: "hsl(var(--chart-4))",
          5: "hsl(var(--chart-5))",
          6: "hsl(var(--chart-6))",
        },
      },
      // text-primary is the red TEXT colour (readable on dark too); bg-primary and border-primary stay the party red.
      textColor: {
        primary: { DEFAULT: "hsl(var(--primary-text))" },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      boxShadow: {
        card: "0 1px 2px 0 rgb(31 31 31 / 0.04), 0 1px 3px 0 rgb(31 31 31 / 0.07)",
      },
    },
  },
  plugins: [animate],
};

export default config;
