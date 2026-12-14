"use client";

import { ErrorView } from "@/components/common/error-view";
import "./globals.css";

/** Only when the root layout itself fails: it replaces the whole document. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="ar" dir="rtl">
      <body>
        <ErrorView digest={error.digest} />
      </body>
    </html>
  );
}
