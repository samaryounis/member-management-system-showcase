"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import { toast } from "sonner";
import { FormField } from "@/components/common/form-field";
import { MemberAvatar } from "@/components/members/member-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NO_CENTER_LABEL } from "@/lib/member-labels";
import { detectQuery, MAX_QUERY_LENGTH } from "@/lib/search";
import type { ParticipationRoleCode } from "@/lib/validation/activity";
import { addAttendeeAction } from "@/server/activities/actions";
import type { QuickResult } from "@/server/members/query";
import { RoleSelect } from "./role-select";

/** Search a member (same rules as the quick search) and add them with a role. Stays open to add several in a row. */
export function AddAttendeeDialog({ activityId }: { activityId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [role, setRole] = useState<ParticipationRoleCode>("ATTENDEE");
  const [results, setResults] = useState<QuickResult[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    setResults(null);
    setFailed(false);
    setNotice(null);
    if (!open || detectQuery(q).kind === "empty") return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search/quick?${new URLSearchParams({ q, activity: activityId })}`, { signal: ctrl.signal, cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { results: QuickResult[]; notice: string | null };
        setNotice(data.notice);
        setResults(data.results);
      } catch {
        if (!ctrl.signal.aborted) setFailed(true);
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, open, activityId]);

  function add(memberId: string) {
    start(async () => {
      const r = await addAttendeeAction({ activityId, memberId, role });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "تم");
      setResults((list) => list?.map((m) => (m.id === memberId ? { ...m, attending: true } : m)) ?? null);
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQ("");
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">
          <UserPlus className="h-4 w-4" aria-hidden />
          إضافة حضور
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>إضافة حضور</DialogTitle>
          <DialogDescription>ابحث عن العضو ثم اضغط «إضافة». تظهر نتائج الأعضاء في نطاقك فقط.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField id="attendee-q" label="الاسم، كود الحزب، الموبايل أو الرقم القومي" className="sm:col-span-2">
            <Input id="attendee-q" type="search" autoComplete="off" autoFocus value={q} maxLength={MAX_QUERY_LENGTH} onChange={(e) => setQ(e.target.value)} />
          </FormField>
          <RoleSelect id="attendee-role" value={role} onChange={setRole} />
        </div>
        <div className="max-h-80 min-h-24 overflow-y-auto" aria-live="polite">
          {failed ? (
            <p className="py-6 text-center text-sm text-destructive">تعذر البحث، حاول مرة أخرى</p>
          ) : results === null ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{detectQuery(q).kind === "empty" ? "اكتب للبحث" : "جارٍ البحث…"}</p>
          ) : results.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{notice ?? "لا توجد نتائج"}</p>
          ) : (
            <ul className="divide-y">
              {results.map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-2 text-sm" data-attendee-result={m.id}>
                  <MemberAvatar memberId={m.id} name={m.fullName} hasPhoto={m.hasPhoto} size="thumb" className="h-9 w-9 shrink-0 text-xs [&_span]:text-xs" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{m.fullName}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {m.partyCode ? <span dir="ltr" className="font-mono">{m.partyCode}</span> : "بدون كود"} · {m.center ?? NO_CENTER_LABEL}
                      {m.status === "INACTIVE" ? " · غير نشط" : ""}
                    </p>
                  </div>
                  {m.attending ? (
                    <Badge variant="success">مسجل</Badge>
                  ) : (
                    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => add(m.id)} aria-label={`إضافة ${m.fullName}`}>
                      إضافة
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
