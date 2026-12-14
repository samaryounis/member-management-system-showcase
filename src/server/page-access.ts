import "server-only";
import { notFound, redirect } from "next/navigation";
import { ForbiddenError, NotFoundError } from "./result";

/** For pages (members, activities): a missing record → 404, one outside the user's scope → /forbidden. */
export async function withRecordAccess<T>(load: Promise<T>): Promise<T> {
  try {
    return await load;
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    if (e instanceof ForbiddenError) redirect("/forbidden");
    throw e;
  }
}
