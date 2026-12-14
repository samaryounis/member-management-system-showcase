"use client";

import { ErrorView } from "@/components/common/error-view";

export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  return <ErrorView digest={error.digest} />;
}
