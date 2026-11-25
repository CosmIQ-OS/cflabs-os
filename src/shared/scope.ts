/**
 * CONTRACT: LabScope & RBAC Policy (see DESIGN.md §7.1, R5-R6)
 *
 * GUARANTEES:
 *   - Every Lab-scoped operation receives an explicit, immutable `LabScope`
 *     (no Ambient Authority / global current-user state).
 *   - `assertPermission(scope, permission)` deterministically throws
 *     `ForbiddenError` when the actor's role does not grant `permission`.
 *
 * EXPECTS:
 *   - `labId` is a valid UUID identifying the active Lab context.
 *   - `role` is one of the 4 settled Base Plan roles.
 *
 * FAILURE BEHAVIOR:
 *   - Missing permission → throws `ForbiddenError` with no side effects.
 *
 * DOES NOT:
 *   - Authenticate session tokens or query the database.
 */

import { ForbiddenError } from "./errors";

export const USER_ROLES = [
  "cosmiq_operator",
  "lab_admin",
  "sales",
  "marketing",
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export type Permission =
  | "labs:provision"
  | "labs:switch"
  | "settings:manage"
  | "users:manage"
  | "catalog:read"
  | "catalog:write"
  | "kb:read"
  | "kb:write"
  | "inbox:read"
  | "inbox:act"
  | "customers:read"
  | "customers:write"
  | "leads:read"
  | "leads:write"
  | "marketing:read"
  | "marketing:write"
  | "sync:run"
  | "analytics:read"
  | "audit:read";

export interface LabScope {
  readonly labId: string;
  readonly actorId: string;
  readonly role: UserRole;
}

const ALL_LAB_PERMISSIONS: readonly Permission[] = [
  "settings:manage",
  "users:manage",
  "catalog:read",
  "catalog:write",
  "kb:read",
  "kb:write",
  "inbox:read",
  "inbox:act",
  "customers:read",
  "customers:write",
  "leads:read",
  "leads:write",
  "marketing:read",
  "marketing:write",
  "sync:run",
  "analytics:read",
  "audit:read",
];

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  cosmiq_operator: new Set<Permission>([
    "labs:provision",
    "labs:switch",
    ...ALL_LAB_PERMISSIONS,
  ]),
  lab_admin: new Set<Permission>(ALL_LAB_PERMISSIONS),
  sales: new Set<Permission>([
    "catalog:read",
    "kb:read",
    "inbox:read",
    "inbox:act",
    "customers:read",
    "customers:write",
    "leads:read",
    "leads:write",
    "analytics:read",
  ]),
  marketing: new Set<Permission>([
    "catalog:read",
    "customers:read",
    "marketing:read",
    "marketing:write",
    "analytics:read",
  ]),
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

export function assertPermission(scope: LabScope, permission: Permission): void {
  if (!hasPermission(scope.role, permission)) {
    throw new ForbiddenError(`Role '${scope.role}' cannot perform '${permission}'`);
  }
}
