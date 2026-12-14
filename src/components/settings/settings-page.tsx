import { STRUCTURE_LABELS, type StructureKind } from "@/lib/validation/structure";

/** Shared heading for the settings pages. */
export function SettingsHeader({ kind, note }: { kind: StructureKind; note?: string }) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">الإعدادات</p>
      <h1 className="text-2xl font-bold text-primary">{STRUCTURE_LABELS[kind].many}</h1>
      {note && <p className="mt-1 text-sm text-muted-foreground">{note}</p>}
    </div>
  );
}
