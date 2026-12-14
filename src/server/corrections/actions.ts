"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { correctionDescriptionSchema, handleCorrectionSchema } from "@/lib/validation/member";
import { runAction } from "../action-helpers";
import type { ActionResult } from "../result";
import { createCorrectionRequest, handleCorrectionRequest } from "./service";

export async function createCorrectionAction(memberId: string, description: string): Promise<ActionResult> {
  return runAction(
    "correction.create",
    async (actor) => {
      const id = z.string().min(1).max(40).parse(memberId);
      await createCorrectionRequest(actor, id, correctionDescriptionSchema.parse(description));
      revalidatePath(`/members/${id}`);
      revalidatePath("/", "layout"); // sidebar badge with the OPEN count
    },
    "تم تسجيل طلب التصحيح",
  );
}

export async function handleCorrectionAction(input: unknown): Promise<ActionResult> {
  return runAction(
    "correction.handle",
    async (actor) => {
      const v = handleCorrectionSchema.parse(input);
      await handleCorrectionRequest(actor, v.id, v.status, v.note);
      revalidatePath("/", "layout");
    },
    "تم حفظ القرار",
  );
}
