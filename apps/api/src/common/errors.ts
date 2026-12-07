import { HttpException, HttpStatus } from "@nestjs/common";

export interface ErrorDetail {
  path: string;
  message: string;
}

/**
 * Business error with a stable machine-readable code (see docs/api/API-SPEC.md §1).
 * Clients switch on `code`, never on `message`.
 */
export class AppException extends HttpException {
  constructor(
    readonly code: string,
    message: string,
    status: HttpStatus = HttpStatus.UNPROCESSABLE_ENTITY,
    readonly details?: ErrorDetail[],
  ) {
    super({ code, message, details }, status);
  }

  static validation(details: ErrorDetail[]): AppException {
    return new AppException("VALIDATION_ERROR", "Some fields are invalid", HttpStatus.BAD_REQUEST, details);
  }
  static unauthenticated(message = "Please sign in again", code = "UNAUTHENTICATED"): AppException {
    return new AppException(code, message, HttpStatus.UNAUTHORIZED);
  }
  static forbidden(message = "You do not have permission to do this", code = "FORBIDDEN"): AppException {
    return new AppException(code, message, HttpStatus.FORBIDDEN);
  }
  static notFound(what = "Resource"): AppException {
    return new AppException("NOT_FOUND", `${what} not found`, HttpStatus.NOT_FOUND);
  }
  static conflict(code: string, message: string): AppException {
    return new AppException(code, message, HttpStatus.CONFLICT);
  }
  static tooManyRequests(message = "Too many requests, please try again later", retryAfterSeconds?: number): AppException {
    const e = new AppException("RATE_LIMITED", message, HttpStatus.TOO_MANY_REQUESTS);
    if (retryAfterSeconds) (e as AppException & { retryAfter?: number }).retryAfter = retryAfterSeconds;
    return e;
  }
}
