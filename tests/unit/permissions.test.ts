import { describe, expect, it } from "vitest";
import { assignableRoles, can, canManageMember, ORG_ROLES } from "@/lib/permissions";

describe("role permissions", () => {
  it("never lets a missing role do anything", () => {
    expect(can(null, "catalogue.view")).toBe(false);
    expect(can(undefined, "quotations.create")).toBe(false);
  });

  it("matches the permission table in the architecture document", () => {
    expect(can("owner", "org.billing")).toBe(true);
    expect(can("admin", "org.billing")).toBe(false);
    expect(can("admin", "team.invite")).toBe(true);
    expect(can("manager", "team.invite")).toBe(false);
    expect(can("manager", "catalogue.manage")).toBe(true);
    expect(can("sales_executive", "catalogue.manage")).toBe(false);
    expect(can("sales_executive", "catalogue.view")).toBe(true);
    expect(can("sales_executive", "customers.view_all")).toBe(false);
    expect(can("sales_executive", "quotations.approve")).toBe(false);
    expect(can("manager", "quotations.approve")).toBe(true);
  });

  it("only lets owners appoint admins, and nobody appoints owners", () => {
    expect(assignableRoles("owner")).toEqual(["admin", "manager", "sales_executive"]);
    expect(assignableRoles("admin")).toEqual(["manager", "sales_executive"]);
    expect(assignableRoles("manager")).toEqual([]);
    expect(assignableRoles("sales_executive")).toEqual([]);
    for (const r of ORG_ROLES) expect(assignableRoles(r)).not.toContain("owner");
  });

  it("protects the owner and admins from lower roles", () => {
    for (const r of ORG_ROLES) expect(canManageMember(r, "owner")).toBe(false);
    expect(canManageMember("admin", "admin")).toBe(false);
    expect(canManageMember("owner", "admin")).toBe(true);
    expect(canManageMember("admin", "sales_executive")).toBe(true);
    expect(canManageMember("manager", "sales_executive")).toBe(false);
  });
});
