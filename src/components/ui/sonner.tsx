"use client";

import { Toaster as Sonner } from "sonner";
import { useResolvedTheme } from "@/components/theme/use-theme";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/** App toaster: follows the page's light / dark theme, right-to-left, top-left corner (away from the RTL sidebar). */
const Toaster = ({ ...props }: ToasterProps) => {
  const theme = useResolvedTheme();
  return (
    <Sonner
      theme={theme}
      dir="rtl"
      position="top-left"
      richColors
      closeButton
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg group-[.toaster]:font-sans",
          description: "group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
