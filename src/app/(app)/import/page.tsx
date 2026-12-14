import type { Metadata } from "next";
import Link from "next/link";
import { FormationImport } from "@/components/import/formation-import";
import { MembersImport } from "@/components/import/members-import";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { GOVERNORATE_NAME } from "@/lib/constants";
import { FORMATION_IMPORT_MAX_ROWS, FORMATION_SHEET_COLUMNS } from "@/lib/formation-import";
import { formatNumber } from "@/lib/format";
import { seesAllCenters, type SessionUser } from "@/lib/permissions";
import { firstValue } from "@/lib/url-values";
import { cn } from "@/lib/utils";
import { IMPORT_COLUMNS, IMPORT_MAX_BYTES, IMPORT_MAX_ROWS, importColumnHint, importColumnLabel } from "@/lib/validation/member-import";
import { requirePermission } from "@/server/auth";

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ mode?: string | string[] }> }): Promise<Metadata> {
  return { title: firstValue((await searchParams).mode) === "formation" ? "استيراد تشكيل الأمانة" : "إضافة أعضاء من ملف" };
}

type Mode = "members" | "formation";
const MODES: { mode: Mode; href: string; label: string }[] = [
  { mode: "members", href: "/import", label: "أعضاء جدد" },
  { mode: "formation", href: "/import?mode=formation", label: "تشكيل أمانة" },
];

/** Import (SPEC §12): new members from the template, or (?mode=formation) a secretariat formation sheet (SPEC §12A). */
export default async function ImportPage({ searchParams }: { searchParams: Promise<{ mode?: string | string[] }> }) {
  const user = await requirePermission("import.run");
  const mode: Mode = firstValue((await searchParams).mode) === "formation" ? "formation" : "members";
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-primary">{mode === "formation" ? "استيراد تشكيل الأمانة" : "إضافة أعضاء من ملف"}</h1>
          <p className="text-sm text-muted-foreground">من ملف CSV. لا يُحفظ أي شيء قبل المعاينة والتأكيد.</p>
        </div>
        <nav aria-label="نوع الملف" className="inline-flex rounded-lg bg-muted p-1 text-sm">
          {MODES.map((m) => (
            <Link
              key={m.mode}
              href={m.href}
              aria-current={m.mode === mode ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5",
                m.mode === mode ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m.label}
            </Link>
          ))}
        </nav>
      </div>

      {mode === "formation" ? <FormationImport /> : <MembersImport />}
      {mode === "formation" ? <FormationHelp /> : <MembersHelp user={user} />}
    </div>
  );
}

function MembersHelp({ user }: { user: SessionUser }) {
  return (
    <section className="space-y-3 rounded-xl border bg-card p-5 text-sm shadow-card">
      <h2 className="font-semibold">قبل الرفع</h2>
      <ul className="list-disc space-y-1 ps-5">
        <li>
          الحد الأقصى {formatNumber(IMPORT_MAX_BYTES / 1024 / 1024)} ميجابايت و{formatNumber(IMPORT_MAX_ROWS)} صف. احفظ الملف من Excel بصيغة «CSV UTF-8».
        </li>
        <li>في Excel اجعل كل الخلايا «نص» (Text) قبل الكتابة أو اللصق، وإلا سيغيّر الرقم القومي والتواريخ ويحذف الصفر من أول كود الحزب.</li>
        <li>الإضافة من ملف تضيف أعضاء جددًا فقط وحالتهم «نشط»، ولا تعدّل عضوًا مسجلًا. الصور لا تُضاف من الملف.</li>
        {!seesAllCenters(user) && <li>يمكنك الإضافة في المراكز التي في نطاقك فقط، والمركز مطلوب في كل صف.</li>}
      </ul>
      <details>
        <summary className="cursor-pointer font-medium text-primary">شرح الأعمدة ({formatNumber(IMPORT_COLUMNS.length)})</summary>
        <div className="mt-3 rounded border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>العمود</TableHead>
                <TableHead>المعنى</TableHead>
                <TableHead>مطلوب</TableHead>
                <TableHead>القيم المقبولة</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {IMPORT_COLUMNS.map((c) => (
                <TableRow key={c.key}>
                  <TableCell dir="ltr" className="text-right font-mono text-xs">
                    {c.key}
                  </TableCell>
                  <TableCell>{importColumnLabel(c.field)}</TableCell>
                  <TableCell>{c.required ? "نعم" : ""}</TableCell>
                  <TableCell className="text-muted-foreground">{importColumnHint(c)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </details>
    </section>
  );
}

function FormationHelp() {
  return (
    <section className="space-y-3 rounded-xl border bg-card p-5 text-sm shadow-card">
      <h2 className="font-semibold">ملف التشكيل</h2>
      <ul className="list-disc space-y-1 ps-5">
        <li>
          احفظ ورقة التشكيل من Excel بصيغة «CSV UTF-8» (الشعارات لا تُحفظ، وهذا طبيعي). الحد الأقصى {formatNumber(FORMATION_IMPORT_MAX_ROWS)} صف.
        </li>
        <li>
          فوق صف الأعمدة عنوان يحدد المستوى: «تشكيل أمانة مركز ديروط» أو «تشكيل أمانة المحافظة» (أو «تشكيل أمانة محافظة {GOVERNORATE_NAME}»).
        </li>
        <li>صف الأعمدة: {FORMATION_SHEET_COLUMNS.map((c) => `«${c.label}»`).join("، ")}، بأي ترتيب، ولا أعمدة غيرها.</li>
        <li>
          صف لكل موقع. الموقع التنظيمي كما في صفحة التشكيل: «أمين المركز» (أو «أمين المحافظة»)، «أمين مساعد» و«عضو هيئة مكتب» (يتكرران)،
          «أمين التنظيم»، وأمين كل أمانة نوعية باسمها، مثل «أمانة الشباب» أو «أمين أمانة الشباب». تُقبل أيضًا «هيئة المكتب» و«أمينة»
          و«مساعدة» و«عضوة» (مثل «أمينة مساعدة» و«عضوة هيئة المكتب»). أي نص آخر خطأ ولا يُخمَّن.
        </li>
        <li>
          يُطابَق كل صف بالرقم القومي مع عضو مسجل في نطاقك، ويُحفظ له الأمانة والمستوى والدور فقط. الاسم والتلفون في الملف لا يغيّران ملف العضو
          أبدًا؛ إن اختلفا يظهر تنبيه.
        </li>
        <li>
          موقع لفرد واحد مكرر في الملف خطأ. وموقع لفرد واحد يشغله عضو آخر الآن: تنبيه يذكر من يشغله، والاستيراد لا يغيّر شاغله؛ يظهر الاثنان في
          التشكيل مع تنبيه، وتصحح ذلك يدويًا.
        </li>
        <li>
          الصفوف «غير مسجل» تُنزَّل في «ملف استكمال غير المسجلين» بصيغة نموذج الأعضاء، وفيه ما في الورقة فقط. أكمل الأعمدة المطلوبة (ومنها
          المركز الحزبي) ثم أضفها من «أعضاء جدد». افتحه في Excel من «بيانات ← من نص/CSV» واجعل عمودي الرقم القومي والتلفون «نص»، وإلا
          تغيّرت الأرقام.
        </li>
      </ul>
    </section>
  );
}
