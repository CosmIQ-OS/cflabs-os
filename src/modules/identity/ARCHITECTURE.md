# Identity & Tenancy — Architecture

**Status:** Existing

## Purpose

Owns labs, branches, users, roles, credentials, and the tenant context used to enforce row-level security (RLS) across every module.

## Owns

- `labs`, `branches`
- `users`, `roles`, `user_roles`
- Credentials and provider secrets (encrypted)
- Tenant/branch context resolution
- RBAC permission catalog (`enquiry:*`, `catalog:*`, `marketing:*`, `hitl:*`, and future `legal:*`)

## Public Facade (intended)

- Resolve the authenticated principal and active `lab_id` / `branch_id`.
- Assert a permission before a module action.
- Provide an agent service account and its granted scopes.
- Resolve HITL role assignments for approval routing.

## Depends On

- Infrastructure only (database, secret store).

## Emits / Consumes

- Emits: `identity.user.created`, `identity.role.changed`.
- Consumes: none.

## Hard Rules

1. Every tenant-scoped transaction starts with a validated `lab_id` context.
2. Agents receive explicit service scopes; they never inherit broad admin rights.
3. Secrets are never logged or returned by facades.
4. Permission checks happen inside the module boundary, not only in the UI.

## Current Implementation

- `credentials.ts`: credential handling.
- `index.ts`: public identity facade.

## Target Layout

```text
identity/
  ARCHITECTURE.md
  domain/            # principal, role, permission policies
  application/       # use cases: invite, assign role, resolve tenant
  infrastructure/    # persistence, secret store adapters
  api/               # thin transport adapters
```

## Migration Notes

- Add HITL role mapping used by `hitl` assignment.
- Add agent service-account scopes aligned with `platform/tools`.
