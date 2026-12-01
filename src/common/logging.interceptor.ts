import {
  HttpException,
  Injectable,
  Logger,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from "@nestjs/common";
import type { IncomingMessage, ServerResponse } from "node:http";
import { performance } from "node:perf_hooks";
import { finalize, tap } from "rxjs";

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger(LoggingInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler) {
    const http = context.switchToHttp();
    const request = http.getRequest<IncomingMessage>();
    const response = http.getResponse<ServerResponse>();
    const startedAt = performance.now();
    let errorStatus: number | undefined;

    return next.handle().pipe(
      tap({
        error: (error: unknown) => {
          errorStatus = error instanceof HttpException ? error.getStatus() : 500;
        },
      }),
      finalize(() => {
        const statusCode = errorStatus ?? response.statusCode;
        const entry = {
          event: "http.request",
          method: request.method,
          path: request.url?.split("?", 1)[0],
          statusCode,
          requestId: response.getHeader("X-Request-Id"),
          durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
        };
        if (statusCode >= 500) this.logger.error(entry);
        else if (statusCode >= 400) this.logger.warn(entry);
        else this.logger.log(entry);
      }),
    );
  }
}
