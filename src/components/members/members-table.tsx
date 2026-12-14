import Link from "next/link";
import { MemberAvatar } from "@/components/members/member-avatar";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatNumber } from "@/lib/format";
import { NO_CENTER_LABEL } from "@/lib/member-labels";
import type { MemberRow } from "@/server/members/query";

/**
 * The one member table (members list, advanced search, browse). Click a name → member file.
 * Never shows phone or national ID. Columns can be hidden when they are the same for every row (e.g. browse by center).
 */
export function MembersTable({
  rows,
  hide = {},
  showJoinDate = false,
  showActivities = false,
  emptyText = "لا يوجد أعضاء مطابقون.",
}: {
  rows: MemberRow[];
  hide?: { center?: boolean; unit?: boolean };
  showJoinDate?: boolean;
  showActivities?: boolean;
  emptyText?: string;
}) {
  const cols = 5 + (hide.center ? 0 : 1) + (hide.unit ? 0 : 1) + (showJoinDate ? 1 : 0) + (showActivities ? 1 : 0);
  return (
    // Narrower when columns are hidden (browse group pages sit next to the tree panel).
    <Table className={cols <= 5 ? "min-w-[540px]" : cols === 6 ? "min-w-[640px]" : "min-w-[760px]"}>
      <TableHeader>
        <TableRow>
          <TableHead className="w-14">
            <span className="sr-only">الصورة</span>
          </TableHead>
          <TableHead className="w-24">كود الحزب</TableHead>
          <TableHead>الاسم</TableHead>
          {!hide.center && <TableHead className="w-32">المركز</TableHead>}
          {!hide.unit && <TableHead className="w-36">الوحدة الحزبية</TableHead>}
          <TableHead className="w-32">المنصب</TableHead>
          {showJoinDate && <TableHead className="w-32">تاريخ الانضمام</TableHead>}
          {showActivities && <TableHead className="w-24 text-center">الفعاليات</TableHead>}
          <TableHead className="w-44">الحالة</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 && (
          <TableRow>
            <TableCell colSpan={cols} className="py-10 text-center text-muted-foreground">
              {emptyText}
            </TableCell>
          </TableRow>
        )}
        {rows.map((m) => (
          <TableRow key={m.id} data-member-row>
            <TableCell className="py-2">
              <MemberAvatar memberId={m.id} name={m.fullName} hasPhoto={m.hasPhoto} size="thumb" className="h-9 w-9 text-xs [&_span]:text-xs" />
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <span dir="ltr" className="font-mono">
                {m.partyCode ?? "—"}
              </span>
            </TableCell>
            <TableCell className="whitespace-nowrap font-medium">
              <Link href={`/members/${m.id}`} className="text-primary hover:underline">
                {m.fullName}
              </Link>
            </TableCell>
            {!hide.center && <TableCell className="whitespace-nowrap">{m.center ?? NO_CENTER_LABEL}</TableCell>}
            {!hide.unit && <TableCell className="whitespace-nowrap text-muted-foreground">{m.partyUnit ?? "—"}</TableCell>}
            <TableCell className="whitespace-nowrap">{m.position}</TableCell>
            {showJoinDate && <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(m.joinDate)}</TableCell>}
            {showActivities && <TableCell className="text-center">{formatNumber(m.activityCount)}</TableCell>}
            <TableCell>
              <div className="flex gap-1 whitespace-nowrap">
                {m.status === "ACTIVE" ? <Badge variant="success">نشط</Badge> : <Badge variant="neutral">غير نشط</Badge>}
                {m.consentMissing && <Badge variant="warning">الموافقة غير مسجلة</Badge>}
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
