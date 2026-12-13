import { BarChart3, Building2, CreditCard, CalendarClock, IndianRupee, Contact, FileText, LayoutDashboard, LifeBuoy, Package, Percent, ShieldCheck, SlidersHorizontal, Users, type LucideIcon } from "lucide-react";
import type { Permission } from "@/lib/permissions";

export type NavItem = { href: string; label: string; icon: LucideIcon; permission?: Permission };
export type NavGroup = { label: string; items: NavItem[] };

/**
 * Sidebar navigation. Modules appear here as they are built (Phase 3 adds
 * Customers and Products, Phase 4 Quotations, and so on), so there are no
 * links to pages that don't exist yet.
 */
export const NAV: NavGroup[] = [
  { label: "Overview", items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }] },
  {
    label: "Sales",
    items: [
      { href: "/quotations", label: "Quotations", icon: FileText },
      { href: "/approvals", label: "Approvals", icon: ShieldCheck, permission: "quotations.approve" },
      { href: "/follow-ups", label: "Follow-ups", icon: CalendarClock },
      { href: "/customers", label: "Customers", icon: Contact },
      { href: "/products", label: "Products", icon: Package, permission: "catalogue.view" },
    ],
  },
  {
    label: "Money",
    items: [
      { href: "/payments", label: "Payments", icon: IndianRupee },
      { href: "/reports", label: "Reports", icon: BarChart3 },
    ],
  },
  {
    label: "Settings",
    items: [
      { href: "/settings/organization", label: "Business profile", icon: Building2, permission: "org.update" },
      { href: "/settings/quotations", label: "Quotation settings", icon: SlidersHorizontal, permission: "org.update" },
      { href: "/settings/pricing", label: "Pricing rules", icon: Percent, permission: "pricing_rules.manage" },
      { href: "/settings/approvals", label: "Approval rules", icon: ShieldCheck, permission: "approval_rules.manage" },
      { href: "/settings/team", label: "Team", icon: Users, permission: "team.view" },
      { href: "/settings/billing", label: "Plan and billing", icon: CreditCard, permission: "org.update" },
    ],
  },
  { label: "Support", items: [{ href: "/help", label: "Help centre", icon: LifeBuoy }] },
];

export const ROUTE_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  customers: "Customers",
  quotations: "Quotations",
  approvals: "Approvals",
  "follow-ups": "Follow-ups",
  payments: "Payments",
  receipt: "Receipt",
  reports: "Reports",
  billing: "Plan and billing",
  admin: "Admin",
  plans: "Plans",
  announcements: "Announcements",
  organizations: "Organizations",
  pricing: "Pricing rules",
  products: "Products",
  categories: "Categories",
  new: "New",
  edit: "Edit",
  settings: "Settings",
  organization: "Business profile",
  team: "Team",
};
