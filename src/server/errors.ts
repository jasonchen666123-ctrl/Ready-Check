export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "DUPLICATE_SIGNUP"
  | "DEADLINE_PASSED"
  | "EVENT_CLOSED"
  | "CHARACTER_MISMATCH"
  | "CAPACITY_FULL"
  | "ROLE_FULL"
  | "INVALID_STATE"
  | "REGION_REQUIRED"
  | "UPSTREAM";

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 400,
  DUPLICATE_SIGNUP: 409,
  DEADLINE_PASSED: 409,
  EVENT_CLOSED: 409,
  CHARACTER_MISMATCH: 400,
  CAPACITY_FULL: 409,
  ROLE_FULL: 409,
  INVALID_STATE: 409,
  REGION_REQUIRED: 428,
  UPSTREAM: 502,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
    this.status = STATUS[code];
  }
}

export const isUniqueViolation = (e: unknown, constraint?: string) =>
  typeof e === "object" &&
  e !== null &&
  (e as { code?: string }).code === "23505" &&
  (!constraint || (e as { constraint?: string }).constraint === constraint);
