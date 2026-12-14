"use server";

import { revalidatePath } from "next/cache";
import {
  createStructureSchema,
  deleteStructureSchema,
  moveStructureSchema,
  renameStructureSchema,
  type StructureKind,
} from "@/lib/validation/structure";
import { runAction } from "../action-helpers";
import type { ActionResult } from "../result";
import { createStructureItem, deleteStructureItem, moveStructureItem, renameStructureItem } from "./service";
import { importVillagesCsv, previewVillagesCsv, type VillagesCsvPreview } from "./villages-csv";

const PATHS: Record<StructureKind, string> = {
  center: "/settings/centers",
  village: "/settings/villages",
  position: "/settings/positions",
  committee: "/settings/committees",
  committeeRole: "/settings/committee-roles",
  originGov: "/settings/origins",
  originDistrict: "/settings/origins",
};

function refresh(kind: StructureKind) {
  revalidatePath(PATHS[kind]);
  if (kind === "center") {
    // center names/order shown there too
    revalidatePath("/settings/villages");
  }
  if (kind === "center" || kind === "village") revalidatePath("/browse", "layout"); // browse cards and tree
}

export async function createStructureAction(input: unknown): Promise<ActionResult<number>> {
  return runAction("settings.manage", async (user) => {
    const v = createStructureSchema.parse(input);
    const id = await createStructureItem(user, v.kind, v.name, v.parentId, v.districtType);
    refresh(v.kind);
    return id;
  }, "تمت الإضافة");
}

export async function renameStructureAction(input: unknown): Promise<ActionResult> {
  return runAction("settings.manage", async (user) => {
    const v = renameStructureSchema.parse(input);
    await renameStructureItem(user, v.kind, v.id, v.name, v.districtType, v.centerLevelName);
    refresh(v.kind);
  }, "تم حفظ الاسم");
}

export async function moveStructureAction(input: unknown): Promise<ActionResult> {
  return runAction("settings.manage", async (user) => {
    const v = moveStructureSchema.parse(input);
    await moveStructureItem(user, v.kind, v.id, v.direction);
    refresh(v.kind);
  });
}

export async function deleteStructureAction(input: unknown): Promise<ActionResult> {
  return runAction("settings.manage", async (user) => {
    const v = deleteStructureSchema.parse(input);
    await deleteStructureItem(user, v.kind, v.id);
    refresh(v.kind);
  }, "تم الحذف");
}

// ------------------------------------------------------------------------------------------- villages CSV (SPEC §7A)

export async function previewVillagesCsvAction(fd: FormData): Promise<ActionResult<VillagesCsvPreview>> {
  return runAction("settings.manage", async () => previewVillagesCsv(fd.get("file") as File | null));
}

export async function confirmVillagesCsvAction(fd: FormData): Promise<ActionResult<{ created: number; skipped: number }>> {
  return runAction("settings.manage", async (user) => {
    const r = await importVillagesCsv(user, fd.get("file") as File | null);
    revalidatePath("/settings/villages");
    revalidatePath("/browse", "layout");
    return r;
  });
}
