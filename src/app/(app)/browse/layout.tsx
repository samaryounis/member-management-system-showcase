import { BrowseShell } from "@/components/browse/browse-shell";
import { requirePermission } from "@/server/auth";
import { browseTree } from "@/server/browse/queries";

/**
 * Loads the scoped tree once; it stays mounted while the user moves between /browse pages (SPEC §7A).
 * Member saves call revalidatePath("/browse", "layout") so the counts refresh.
 */
export default async function BrowseLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePermission("member.view");
  const tree = await browseTree(user);
  return <BrowseShell tree={tree}>{children}</BrowseShell>;
}
