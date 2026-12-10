/**
 * Role -> permission map. The single source of truth for what each
 * organization role may do in the application layer. The database enforces
 * the same rules again through RLS (supabase/migrations), so a mistake here
 * cannot expose another organization's data.
 *
 * Custom roles (Business plan, Phase 7) will map to these same permission names.
 */
export const ORG_ROLES = ["owner", "admin", "manager", "sales_executive"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const ROLE_LABELS: Record<OrgRole, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  sales_executive: "Sales Executive",
};

export const ROLE_DESCRIPTIONS: Record<OrgRole, string> = {
  owner: "Full control, including billing and ownership.",
  admin: "Manages settings, team, pricing and approval rules.",
  manager: "Manages catalogue, all customers and quotations; approves at manager level.",
  sales_executive: "Creates quotations for own customers.",
};

const PERMISSIONS = {
  "org.update": ["owner", "admin"],
  "org.billing": ["owner"],
  "team.view": ["owner", "admin"],
  "team.invite": ["owner", "admin"],
  "team.manage": ["owner", "admin"],
  "team.manage_admins": ["owner"],
  "catalogue.view": ["owner", "admin", "manager", "sales_executive"],
  "catalogue.manage": ["owner", "admin", "manager"],
  "customers.view_all": ["owner", "admin", "manager"],
  "customers.create": ["owner", "admin", "manager", "sales_executive"],
  "pricing_rules.manage": ["owner", "admin"],
  "approval_rules.manage": ["owner", "admin"],
  "quotations.view_all": ["owner", "admin", "manager"],
  "quotations.create": ["owner", "admin", "manager", "sales_executive"],
  "quotations.approve": ["owner", "admin", "manager"],
  "payments.manage": ["owner", "admin", "manager"],
  "reports.view_all": ["owner", "admin", "manager"],
  "activity.view_all": ["owner", "admin", "manager"],
} as const satisfies Record<string, readonly OrgRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: OrgRole | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly OrgRole[]).includes(role);
}

/** Roles that `actorRole` is allowed to assign through invitations or role changes. */
export function assignableRoles(actorRole: OrgRole): OrgRole[] {
  if (actorRole === "owner") return ["admin", "manager", "sales_executive"];
  if (actorRole === "admin") return ["manager", "sales_executive"];
  return [];
}

/** Whether `actorRole` may change or disable a member who currently has `targetRole`. */
export function canManageMember(actorRole: OrgRole, targetRole: OrgRole): boolean {
  if (targetRole === "owner") return false;
  if (actorRole === "owner") return true;
  if (actorRole === "admin") return targetRole === "manager" || targetRole === "sales_executive";
  return false;
}
