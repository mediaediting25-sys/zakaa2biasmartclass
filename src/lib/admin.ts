export const managedRoles = ["admin", "teacher", "student", "parent"] as const;
export const administrativePermissions = ["general_admin", "users", "roles", "invites", "pricing", "news", "settings", "subscriptions", "subjects", "centers", "groups", "students", "reports", "messages"] as const;
export type AdministrativePermission = typeof administrativePermissions[number];
export function canUseAdminSection(owner: boolean, permissions: readonly string[], section: AdministrativePermission) {
  return owner || permissions.includes("general_admin") || permissions.includes(section);
}
/**
 * A general admin may add the admin role to someone who is not an admin yet. Removing an
 * administrator, and appointing one where only sections are held, stays with the owner.
 */
export function canManageRoles(actorIsOwner: boolean, target: { is_owner: boolean; roles: string[] }, role: string, actorIsGeneralAdmin = false) {
  if (target.is_owner) return false;
  if (actorIsOwner) return true;
  if (role === "admin") return actorIsGeneralAdmin && !target.roles.includes("admin");
  return !target.roles.includes("admin");
}

/** Nobody hands out a section he does not hold, and general administration stays with the owner. */
export function canGrantPermission(actorIsOwner: boolean, actorPermissions: readonly string[], permission: string) {
  if (actorIsOwner) return true;
  if (permission === "general_admin") return false;
  return actorPermissions.includes("general_admin") || actorPermissions.includes(permission);
}

export function canManageBlock(
  actorIsOwner: boolean,
  actorId: string,
  target: { user_id: string; is_owner: boolean; roles: string[] },
) {
  if (target.user_id === actorId || target.is_owner) return false;
  return actorIsOwner || !target.roles.includes("admin");
}
