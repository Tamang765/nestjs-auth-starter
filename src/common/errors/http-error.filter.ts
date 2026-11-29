import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { STATUS_CODES } from "node:http";
import type { ApiResponse } from "../api-response.js";
import { ApplicationError } from "./application.error.js";
import { ErrorCode } from "./error-code.enum.js";

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrorFilter.name);

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<ServerResponse>();
    const adapter = this.adapterHost.httpAdapter;
    if (adapter.isHeadersSent(response)) {
      adapter.end(response);
      return;
    }
    const requestId = String(
      response.getHeader("X-Request-Id") ?? randomUUID(),
    );
    const statusCode = error instanceof HttpException ? error.getStatus() : 500;
    const body: ApiResponse<never> = {
      statusCode,
      requestId,
      data: null,
      details: [],
      code: ErrorCode.HttpError,
      message: STATUS_CODES[statusCode] ?? "HTTP error",
    };
    if (error instanceof ApplicationError) {
      body.code = error.code;
      body.message = error.message;
      if (error.details) body.details = error.details;
    } else if (statusCode === 401) {
      body.code = ErrorCode.Unauthorized;
    } else if (statusCode === 404) {
      body.code = ErrorCode.NotFound;
    } else if (statusCode === 500) {
      body.code = ErrorCode.InternalServerError;
      this.logger.error({ requestId, statusCode, message: body.message });
    }
    adapter.setHeader(response, "X-Request-Id", requestId);
    adapter.reply(response, body, statusCode);
  }
}
