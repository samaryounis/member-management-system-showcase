import "server-only";
import { notFound, redirect } from "next/navigation";
import type { SessionUser } from "@/lib/permissions";
import { resolveBrowseGroup, type BrowseGroup } from "./queries";

/** For browse pages: unknown group → 404, a center outside the scope → /forbidden (like a member file). */
export async function loadBrowseGroup(user: SessionUser, centerParam: string, villageParam?: string): Promise<BrowseGroup> {
  const g = await resolveBrowseGroup(user, centerParam, villageParam);
  if (g === "notFound") notFound();
  if (g === "forbidden") redirect("/forbidden");
  return g;
}
