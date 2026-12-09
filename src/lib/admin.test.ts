import { expect, it } from "vitest";
import { administrativePermissions, canGrantPermission, canManageBlock, canManageRoles, canUseAdminSection } from "./admin";
it("gives general administration access to all fourteen sections", () => {
  expect(administrativePermissions).toHaveLength(14);
  for (const permission of administrativePermissions) expect(canUseAdminSection(false, ["general_admin"], permission)).toBe(true);
});
it("general administrators still cannot change or block other administrators", () => {
  expect(canManageRoles(false, { is_owner: false, roles: ["admin"] }, "teacher")).toBe(false);
  expect(canManageBlock(false, "general", { user_id: "other", is_owner: false, roles: ["admin"] })).toBe(false);
});
it("allows the owner to access every administrative section without grants", () => {
  for (const permission of administrativePermissions) expect(canUseAdminSection(true, [], permission)).toBe(true);
});
it("separates news administration from pricing and user administration", () => {
  expect(canUseAdminSection(false, ["news"], "news")).toBe(true);
  expect(canUseAdminSection(false, ["news"], "pricing")).toBe(false);
  expect(canUseAdminSection(false, ["news"], "users")).toBe(false);
});
it("does not give an administrator any section by default", () => {
  for (const permission of administrativePermissions) expect(canUseAdminSection(false, [], permission)).toBe(false);
});
it("keeps the owner dashboard sections separate from each other", () => {
  expect(canUseAdminSection(false, ["groups"], "groups")).toBe(true);
  expect(canUseAdminSection(false, ["groups"], "students")).toBe(false);
  expect(canUseAdminSection(false, ["students"], "reports")).toBe(false);
  expect(canUseAdminSection(false, ["reports"], "groups")).toBe(false);
  expect(canUseAdminSection(false, ["groups"], "messages")).toBe(false);
});
it("grants subjects separately and removes access when the grant is revoked", () => {
  expect(canUseAdminSection(false, ["subjects"], "subjects")).toBe(true);
  expect(canUseAdminSection(false, ["subjects"], "pricing")).toBe(false);
  expect(canUseAdminSection(false, ["pricing"], "subjects")).toBe(false);
  expect(canUseAdminSection(false, [], "subjects")).toBe(false);
});
it("protects the owner's roles from all administrators", () => {
  expect(canManageRoles(true, { is_owner: true, roles: ["admin"] }, "admin")).toBe(false);
  expect(canManageRoles(false, { is_owner: true, roles: ["admin"] }, "teacher")).toBe(false);
});
it("only the owner may appoint or manage administrators", () => {
  expect(canManageRoles(false, { is_owner: false, roles: ["student"] }, "admin")).toBe(false);
  expect(canManageRoles(false, { is_owner: false, roles: ["admin"] }, "teacher")).toBe(false);
  expect(canManageRoles(true, { is_owner: false, roles: ["student"] }, "admin")).toBe(true);
});
it("never allows the platform owner to be blocked", () => {
  expect(canManageBlock(true, "owner", { user_id: "owner", is_owner: true, roles: ["admin"] })).toBe(false);
  expect(canManageBlock(false, "admin", { user_id: "owner", is_owner: true, roles: ["admin"] })).toBe(false);
});
it("prevents administrators from blocking themselves or other administrators", () => {
  expect(canManageBlock(false, "admin-1", { user_id: "admin-1", is_owner: false, roles: ["admin"] })).toBe(false);
  expect(canManageBlock(false, "admin-1", { user_id: "admin-2", is_owner: false, roles: ["admin"] })).toBe(false);
});
it("allows administrators to block students and the owner to manage administrators", () => {
  expect(canManageBlock(false, "admin", { user_id: "student", is_owner: false, roles: ["student"] })).toBe(true);
  expect(canManageBlock(true, "owner", { user_id: "admin", is_owner: false, roles: ["admin"] })).toBe(true);
});
it("grants centers separately and removes access when the grant is revoked", () => {
  expect(canUseAdminSection(false, ["centers"], "centers")).toBe(true);
  expect(canUseAdminSection(false, ["centers"], "subjects")).toBe(false);
  expect(canUseAdminSection(false, ["subjects"], "centers")).toBe(false);
  expect(canUseAdminSection(false, [], "centers")).toBe(false);
});

it("lets a general admin add the admin role but never remove one", () => {
  expect(canManageRoles(false, { is_owner: false, roles: ["student"] }, "admin", true)).toBe(true);
  expect(canManageRoles(false, { is_owner: false, roles: ["admin"] }, "admin", true)).toBe(false);
  expect(canManageRoles(false, { is_owner: false, roles: ["student"] }, "admin")).toBe(false);
  expect(canManageRoles(false, { is_owner: true, roles: ["student"] }, "admin", true)).toBe(false);
});
it("hands out only the sections the actor holds, and never general administration", () => {
  expect(canGrantPermission(true, [], "general_admin")).toBe(true);
  expect(canGrantPermission(false, [], "general_admin")).toBe(false);
  expect(canGrantPermission(false, ["invites"], "general_admin")).toBe(false);
  expect(canGrantPermission(false, ["general_admin"], "pricing")).toBe(true);
  expect(canGrantPermission(false, ["invites"], "pricing")).toBe(false);
  expect(canGrantPermission(false, ["invites"], "invites")).toBe(true);
  expect(canGrantPermission(false, [], "invites")).toBe(false);
});
