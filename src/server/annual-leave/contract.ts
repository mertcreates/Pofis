import {
  isAnnualLeaveSourceId,
  type AnnualLeaveData,
  type AnnualLeaveErrorCode,
  type AnnualLeaveSourceId,
} from "@/domain/rules/annual-leave";

const annualLeaveErrorIdentity = Symbol.for("pofis.annual-leave-error");

/**
 * Typed error raised across all annual-leave providers; survives Next dev HMR via `Symbol.for`.
 */
export class AnnualLeaveError extends Error {
  static [Symbol.hasInstance](value: unknown): boolean {
    return (
      value instanceof Error &&
      (value as unknown as Record<symbol, unknown>)[annualLeaveErrorIdentity] === true
    );
  }

  code: AnnualLeaveErrorCode;
  status: number;
  details: Record<string, unknown>;

  constructor(
    message: string,
    code: AnnualLeaveErrorCode = "LEAVE_UNAVAILABLE",
    status = 502,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    Object.defineProperty(this, annualLeaveErrorIdentity, { value: true });
    this.name = "AnnualLeaveError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export type AnnualLeaveFetchOptions = {
  signal?: AbortSignal;
  bypassCache?: boolean;
  clone?: boolean;
};

export type AnnualLeaveProviderDeps = {
  origin?: string;
  fetchImpl?: FetchLike;
  clock?: () => number;
};

export interface AnnualLeaveProvider {
  readonly source: AnnualLeaveSourceId;
  signal?: AbortSignal;
  login(username: string, password: string, options?: { signal?: AbortSignal }): Promise<void>;
  fetchAnnualLeave(options?: AnnualLeaveFetchOptions): Promise<AnnualLeaveData>;
}

/** Projects safe public error fields (plus allowlisted `suggestedSource`) for HTTP JSON responses. */
export function publicAnnualLeaveErrorBody(error: AnnualLeaveError): {
  error: string;
  code: AnnualLeaveErrorCode;
  details?: { suggestedSource: AnnualLeaveSourceId };
} {
  return {
    error: error.message,
    code: error.code,
    ...(isAnnualLeaveSourceId(error.details?.suggestedSource)
      ? { details: { suggestedSource: error.details.suggestedSource } }
      : {}),
  };
}
