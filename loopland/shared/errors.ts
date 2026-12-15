// 오류 코드와 HTTP 상태. docs/API_CONTRACT.md 1절 표와 같아야 한다 (test/unit/errors.test.ts가 확인).

export const ERROR_STATUS = {
  INVALID_REQUEST: 400,
  UNKNOWN_ACTION: 400,
  UNAUTHORIZED: 401,
  AREA_NOT_ALLOWED: 403,
  ACTION_NOT_ALLOWED: 403,
  RECIPIENT_NOT_IN_SESSION: 403,
  OBJECT_NOT_FOUND: 404,
  ITEM_NOT_FOUND: 404,
  CLUE_NOT_FOUND: 404,
  AGENT_NOT_FOUND: 404,
  SESSION_NOT_FOUND: 404,
  MISSION_NOT_FOUND: 404,
  NOT_FOUND: 404,
  NO_ACTIVE_SESSION: 409,
  SESSION_CLOSED: 409,
  SESSION_STATE: 409,
  AGENT_BUSY: 409,
  PROVIDER_UNAVAILABLE: 409,
  RUN_ACTIVE: 409,
  NOT_ADJACENT: 409,
  PATH_BLOCKED: 409,
  OBJECT_NOT_HERE: 409,
  DEPLETED: 409,
  CONDITION_NOT_MET: 409,
  INSUFFICIENT_RESOURCES: 409,
  NO_RECIPE: 409,
  STATION_REQUIRED: 409,
  IDEMPOTENCY_CONFLICT: 409,
  ALREADY_COMPLETED: 409,
  NAME_TAKEN: 409,
  PAYLOAD_TOO_LARGE: 413,
  SUBMISSION_REJECTED: 422,
  RATE_LIMITED: 429,
  LIMIT_REACHED: 429,
  INTERNAL: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export class GameError extends Error {
  readonly code: ErrorCode;
  readonly hint?: string;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, hint?: string, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.hint = hint;
    this.details = details;
  }

  get status(): number {
    return ERROR_STATUS[this.code];
  }
}
