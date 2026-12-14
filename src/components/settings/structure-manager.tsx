"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber } from "@/lib/format";
import { ORIGIN_DISTRICT_TYPE_LABELS, ORIGIN_DISTRICT_TYPES, type OriginDistrictType } from "@/lib/member-labels";
import { secretariatBothNames } from "@/lib/secretariat";
import { cn } from "@/lib/utils";
import { hasParent, isReorderable, parentLabel, STRUCTURE_LABELS, type StructureKind } from "@/lib/validation/structure";
import type { ActionResult } from "@/server/result";
import {
  createStructureAction,
  deleteStructureAction,
  moveStructureAction,
  renameStructureAction,
} from "@/server/structure/actions";
import type { StructureItem } from "@/server/structure/service";

interface ParentOption {
  id: number;
  name: string;
}

/** مركز / قسم / مدينة picker for origin districts. */
function TypeSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: OriginDistrictType) => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as OriginDistrictType)} dir="rtl">
      <SelectTrigger id={id}>
        <SelectValue placeholder="النوع" />
      </SelectTrigger>
      <SelectContent>
        {ORIGIN_DISTRICT_TYPES.map((t) => (
          <SelectItem key={t} value={t}>
            {ORIGIN_DISTRICT_TYPE_LABELS[t]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const displayName = (item: StructureItem) =>
  item.districtType
    ? `${ORIGIN_DISTRICT_TYPE_LABELS[item.districtType]} ${item.name}`
    : item.centerLevelName
      ? secretariatBothNames({ name: item.name, centerLevelName: item.centerLevelName })
      : item.name;

function report(r: ActionResult<unknown>): boolean {
  if (r.ok) {
    if (r.message) toast.success(r.message);
    return true;
  }
  toast.error(r.error);
  return false;
}

/**
 * One reusable manager for the settings lists (centers, villages / party units, positions, committees, origin
 * governorates and districts): list with counts, add, rename, reorder (lists without a parent), delete only when unused.
 * All rules are enforced again on the server; this component only offers what makes sense.
 */
export function StructureManager({
  kind,
  items,
  parents = [],
  defaultParentId,
}: {
  kind: StructureKind;
  items: StructureItem[];
  /** Lists with a parent (villages → centers, origin districts → governorates): for the "add" form and the column. */
  parents?: ParentOption[];
  defaultParentId?: number;
}) {
  const labels = STRUCTURE_LABELS[kind];
  const reorderable = isReorderable(kind);
  const withParent = hasParent(kind);
  const typed = kind === "originDistrict";
  const columnCount = 3 + (reorderable ? 1 : 0) + (withParent ? 1 : 0);
  const parentName = new Map(parents.map((c) => [c.id, c.name]));
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState<string>(defaultParentId ? String(defaultParentId) : "");
  const [districtType, setDistrictType] = useState<string>("");
  const [pending, start] = useTransition();

  function add(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await createStructureAction({
        kind,
        name,
        parentId: parentId ? Number(parentId) : undefined,
        districtType: typed && districtType ? districtType : undefined,
      });
      if (report(r)) setName("");
    });
  }

  function move(id: number, direction: "up" | "down") {
    start(async () => {
      report(await moveStructureAction({ kind, id, direction }));
    });
  }

  return (
    <Card className="shadow-card">
      <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0">
        <CardTitle className="text-base">
          {labels.many} <span className="text-muted-foreground">({formatNumber(items.length)})</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          {withParent && (
            <div className="space-y-1 sm:w-48">
              <Label htmlFor="add-parent">{parentLabel(kind)}</Label>
              <Select value={parentId} onValueChange={setParentId} dir="rtl">
                <SelectTrigger id="add-parent">
                  <SelectValue placeholder={`اختر ${parentLabel(kind)}`} />
                </SelectTrigger>
                <SelectContent>
                  {parents.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {typed && (
            <div className="space-y-1 sm:w-32">
              <Label htmlFor="add-type">النوع</Label>
              <TypeSelect id="add-type" value={districtType} onChange={setDistrictType} />
            </div>
          )}
          <div className="flex-1 space-y-1">
            <Label htmlFor="add-name">إضافة {labels.one}</Label>
            <Input id="add-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="الاسم" />
          </div>
          <Button type="submit" disabled={pending || name.trim().length < 2 || (withParent && !parentId) || (typed && !districtType)}>
            <Plus className="h-4 w-4" aria-hidden />
            إضافة
          </Button>
        </form>

        <div className="rounded-md border">
          {/* table-fixed: "#", name, center and actions keep fixed widths; the stats column takes all remaining width,
              so its centered badges sit midway between the name and actions columns. min-w keeps mobile scrolling. */}
          <Table className="min-w-[760px] table-fixed">
            <TableHeader>
              <TableRow>
                {reorderable && <TableHead className="w-12">#</TableHead>}
                <TableHead className="w-60">الاسم</TableHead>
                {withParent && <TableHead className="w-40">{parentLabel(kind)}</TableHead>}
                <TableHead className="text-center">الإحصائيات</TableHead>
                {/* Fixed width = the button group (4 icon buttons with reorder, 2 without) + padding; centered over it. */}
                <TableHead className={cn("text-center", reorderable ? "w-48" : "w-28")}>الإجراءات</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={columnCount} className="py-8 text-center text-muted-foreground">
                    لا توجد عناصر بعد.
                  </TableCell>
                </TableRow>
              )}
              {items.map((item, index) => (
                <TableRow key={item.id} data-item={item.id}>
                  {reorderable && <TableCell className="text-muted-foreground">{formatNumber(index + 1)}</TableCell>}
                  <TableCell className="truncate font-medium" title={displayName(item)}>
                    {displayName(item)}
                  </TableCell>
                  {withParent && <TableCell className="truncate">{parentName.get(item.parentId ?? 0) ?? "—"}</TableCell>}
                  <TableCell>
                    <div className="flex flex-wrap items-center justify-center gap-1">
                      {item.counts.map((c) => (
                        <Badge key={c.label} variant={c.value ? "secondary" : "outline"} className="font-normal">
                          {formatNumber(c.value)} {c.label}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-center gap-1">
                      {reorderable && (
                        <>
                          <Button variant="ghost" size="icon" aria-label="لأعلى" disabled={pending || index === 0} onClick={() => move(item.id, "up")}>
                            <ArrowUp className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" aria-label="لأسفل" disabled={pending || index === items.length - 1} onClick={() => move(item.id, "down")}>
                            <ArrowDown className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                      <RenameDialog kind={kind} item={item} />
                      {item.inUse ? (
                        <Button variant="ghost" size="icon" disabled aria-label="حذف" title={`لا يمكن الحذف — ${item.inUse}`}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      ) : (
                        <ConfirmDialog
                          trigger={
                            <Button variant="ghost" size="icon" aria-label="حذف" className="text-destructive hover:text-destructive">
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          }
                          title={`حذف ${labels.one}`}
                          description={`سيتم حذف «${displayName(item)}» نهائيًا. هل أنت متأكد؟`}
                          confirmLabel="حذف"
                          destructive
                          onConfirm={async () => report(await deleteStructureAction({ kind, id: item.id }))}
                        />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="text-xs text-muted-foreground">
          الحذف متاح فقط للعناصر غير المستخدمة. مرّر المؤشر على زر الحذف المعطّل لمعرفة السبب.
        </p>
      </CardContent>
    </Card>
  );
}

function RenameDialog({ kind, item }: { kind: StructureKind; item: StructureItem }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(item.name);
  const [type, setType] = useState<string>(item.districtType ?? "");
  const [levelName, setLevelName] = useState(item.centerLevelName ?? "");
  const [pending, start] = useTransition();
  const typed = kind === "originDistrict";
  const secretariat = kind === "committee";

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (pending) return;
        setOpen(o);
        if (o) {
          setValue(item.name);
          setType(item.districtType ?? "");
          setLevelName(item.centerLevelName ?? "");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="تعديل الاسم">
          <Pencil className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{typed ? "تعديل" : "تعديل اسم"} {STRUCTURE_LABELS[kind].one}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await renameStructureAction({
                kind,
                id: item.id,
                name: value,
                districtType: typed && type ? type : undefined,
                centerLevelName: secretariat ? levelName.trim() : undefined,
              });
              if (report(r)) setOpen(false);
            });
          }}
          className="space-y-4"
        >
          {typed && <TypeSelect id={`rename-type-${item.id}`} value={type} onChange={setType} />}
          <Input value={value} onChange={(e) => setValue(e.target.value)} maxLength={60} autoFocus aria-label="الاسم الجديد" />
          {secretariat && (
            <div className="space-y-1">
              <Label htmlFor={`rename-level-${item.id}`}>الاسم على مستوى المركز (اختياري)</Label>
              <Input id={`rename-level-${item.id}`} value={levelName} onChange={(e) => setLevelName(e.target.value)} maxLength={60} />
              <p className="text-xs text-muted-foreground">فقط إذا اختلف عن الاسم على مستوى المحافظة، مثل «أمانة المركز».</p>
            </div>
          )}
          <DialogFooter className="gap-2 sm:justify-start">
            <Button type="submit" disabled={pending || value.trim().length < 2}>
              {pending ? "جارٍ الحفظ..." : "حفظ"}
            </Button>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
              إلغاء
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
