"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "../action-helpers";
import type { ActionResult } from "../result";
import { formationUnregisteredCsv, importFormation, previewFormationImport, type FormationImportPreview } from "./formation-import";
import { importMembers, previewMemberImport, type ImportPreview } from "./members-import";

export async function previewMemberImportAction(fd: FormData): Promise<ActionResult<ImportPreview>> {
  return runAction("import.run", (user) => previewMemberImport(user, fd.get("file")));
}

export async function confirmMemberImportAction(fd: FormData): Promise<ActionResult<{ created: number; errors: number }>> {
  return runAction("import.run", async (user) => {
    const r = await importMembers(user, fd.get("file"), { token: String(fd.get("token") ?? ""), warningsAccepted: fd.get("warningsAccepted") === "yes" });
    revalidatePath("/members");
    revalidatePath("/browse", "layout");
    return r;
  });
}

/** Formation sheet (SPEC §12A): preview. */
export async function previewFormationImportAction(fd: FormData): Promise<ActionResult<FormationImportPreview>> {
  return runAction("import.run", (user) => previewFormationImport(user, fd.get("file")));
}

/** Formation sheet, A: assign the valid rows. */
export async function confirmFormationImportAction(fd: FormData): Promise<ActionResult<{ assigned: number; unchanged: number; errors: number }>> {
  return runAction("import.run", async (user) => {
    const r = await importFormation(user, fd.get("file"), { token: String(fd.get("token") ?? ""), warningsAccepted: fd.get("warningsAccepted") === "yes" });
    revalidatePath("/members");
    revalidatePath("/browse", "layout");
    return r;
  });
}

/** Formation sheet, D: the «غير مسجل» rows as the members import file (the browser saves it). */
export async function formationUnregisteredAction(fd: FormData): Promise<ActionResult<{ csv: string; count: number }>> {
  return runAction("import.run", (user) => formationUnregisteredCsv(user, fd.get("file")));
}
