import { HttpException, HttpStatus } from '@nestjs/common';
import type { ErrorCode, ErrorResponse } from '@gridly/shared/contracts';

const STATUS_BY_CODE: Record<ErrorCode, HttpStatus> = {
  VALIDATION_FAILED: HttpStatus.BAD_REQUEST,
  INVALID_CREDENTIALS: HttpStatus.UNAUTHORIZED,
  UNAUTHENTICATED: HttpStatus.UNAUTHORIZED,
  REFRESH_INVALID: HttpStatus.UNAUTHORIZED,
  FORBIDDEN: HttpStatus.FORBIDDEN,
  NOT_FOUND: HttpStatus.NOT_FOUND,
  EMAIL_TAKEN: HttpStatus.CONFLICT,
  FORMULA_SYNTAX: HttpStatus.BAD_REQUEST,
  FORMULA_TOO_LONG: HttpStatus.BAD_REQUEST,
  FORMULA_TOO_DEEP: HttpStatus.BAD_REQUEST,
  SHEET_OUTDATED: HttpStatus.CONFLICT,
  SHEET_FULL: HttpStatus.UNPROCESSABLE_ENTITY,
  VERSION_TOO_FAR: HttpStatus.UNPROCESSABLE_ENTITY,
  INVITATION_INVALID: HttpStatus.NOT_FOUND,
  INVITATION_OTHER_EMAIL: HttpStatus.FORBIDDEN,
  ALREADY_MEMBER: HttpStatus.CONFLICT,
  LINK_INVALID: HttpStatus.NOT_FOUND,
  CSV_NOT_TEXT: HttpStatus.BAD_REQUEST,
  CSV_TOO_LARGE: HttpStatus.PAYLOAD_TOO_LARGE,
  CSV_TOO_MANY_ROWS: HttpStatus.BAD_REQUEST,
  CSV_TOO_MANY_COLUMNS: HttpStatus.BAD_REQUEST,
  CSV_TOO_MANY_CELLS: HttpStatus.BAD_REQUEST,
  CSV_CELL_TOO_LONG: HttpStatus.BAD_REQUEST,
  CSV_BROKEN_QUOTES: HttpStatus.BAD_REQUEST,
  EXPORT_TOO_SLOW: HttpStatus.UNPROCESSABLE_ENTITY,
  RATE_LIMITED: HttpStatus.TOO_MANY_REQUESTS,
  INTERNAL_ERROR: HttpStatus.INTERNAL_SERVER_ERROR,
};

export class ApiException extends HttpException {
  constructor(readonly error: ErrorResponse) {
    super(error, STATUS_BY_CODE[error.code]);
  }
}
