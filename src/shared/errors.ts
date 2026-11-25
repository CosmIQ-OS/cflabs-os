/**
 * CONTRACT: DomainErrors (see DESIGN.md §3, §6)
 *
 * GUARANTEES:
 *   - Every domain/application failure carries a stable machine-readable `code`
 *     and a suggested HTTP status mapping without importing any HTTP framework.
 *   - Callers can distinguish auth, permission, validation, conflict, and
 *     channel-window failures deterministically via `instanceof DomainError`.
 *
 * EXPECTS:
 *   - Actionable, non-sensitive message text (never embed secrets or SQL dumps).
 *
 * FAILURE BEHAVIOR:
 *   - Pure Error subclasses; construction cannot fail.
 *
 * DOES NOT:
 *   - Format HTTP responses or log errors.
 */

export type DomainErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "CONFLICT"
  | "WINDOW_EXPIRED"
  | "DUPLICATE_EVENT"
  | "TRANSPORT_ERROR";

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly httpStatus: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: DomainErrorCode,
    message: string,
    httpStatus: number,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = "Authentication required") {
    super("UNAUTHORIZED", message, 401);
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = "You do not have permission to perform this action") {
    super("FORBIDDEN", message, 403);
  }
}

export class NotFoundError extends DomainError {
  constructor(entity: string, id?: string) {
    super("NOT_FOUND", id ? `${entity} (${id}) not found` : `${entity} not found`, 404);
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, details?: Record<string, unknown>) {
    super("VALIDATION_ERROR", message, 400, details);
  }
}

export class ConflictError extends DomainError {
  constructor(message: string) {
    super("CONFLICT", message, 409);
  }
}

export class WindowExpiredError extends DomainError {
  constructor(message = "WhatsApp 24-hour customer service window has expired; use an approved template") {
    super("WINDOW_EXPIRED", message, 422);
  }
}

export class DuplicateEventError extends DomainError {
  constructor(message = "Duplicate event ignored") {
    super("DUPLICATE_EVENT", message, 200);
  }
}

export class TransportError extends DomainError {
  constructor(message: string, details?: Record<string, unknown>) {
    super("TRANSPORT_ERROR", message, 502, details);
  }
}
