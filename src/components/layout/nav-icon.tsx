import {
  BadgeCheck,
  Building2,
  CalendarDays,
  ClipboardEdit,
  FileBarChart,
  History,
  Home,
  LayoutDashboard,
  ListTree,
  type LucideIcon,
  MapPin,
  Map,
  Search,
  ShieldCheck,
  Upload,
  UserCog,
  Users,
} from "lucide-react";
import type { NavIcon as NavIconName } from "@/lib/navigation";

const ICONS: Record<NavIconName, LucideIcon> = {
  dashboard: LayoutDashboard,
  members: Users,
  search: Search,
  browse: ListTree,
  activities: CalendarDays,
  reports: FileBarChart,
  import: Upload,
  corrections: ClipboardEdit,
  centers: Building2,
  villages: MapPin,
  origins: Map,
  positions: ShieldCheck,
  committees: Home,
  committeeRoles: BadgeCheck,
  users: UserCog,
  audit: History,
};

export function NavIcon({ name, className }: { name: NavIconName; className?: string }) {
  const Icon = ICONS[name];
  return <Icon className={className} aria-hidden />;
}
