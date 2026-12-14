import { AppShell } from "@/components/layout/app-shell";
import { navForUser } from "@/lib/navigation";
import { hasPermission, memberScopeWhere, ROLE_LABELS, scopedCenterIds } from "@/lib/permissions";
import { requireUser } from "@/server/auth";
import { db } from "@/server/db";

/** Every page in (app) requires a logged-in user who doesn't have to change their password. */
export default async function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await requireUser();

  const centerIds = scopedCenterIds(user);
  const [scopeCenters, openCorrections] = await Promise.all([
    centerIds && centerIds.length > 0
      ? db.center.findMany({ where: { id: { in: centerIds } }, orderBy: { sortOrder: "asc" }, select: { name: true } })
      : Promise.resolve([]),
    hasPermission(user, "correction.handle")
      ? db.dataCorrectionRequest.count({ where: { status: "OPEN", member: memberScopeWhere(user) } })
      : Promise.resolve(0),
  ]);

  const scopeLabel =
    centerIds === null ? "كل المراكز" : scopeCenters.length ? scopeCenters.map((c) => c.name).join("، ") : "لا توجد مراكز مخصصة";

  return (
    <AppShell
      user={{ fullName: user.fullName, username: user.username, roleLabel: ROLE_LABELS[user.role], scopeLabel }}
      search={{ canPhone: hasPermission(user, "member.viewPhone"), canNationalId: hasPermission(user, "nationalId.search") }}
      sections={navForUser(user)}
      badges={{ openCorrections }}
    >
      {children}
    </AppShell>
  );
}
