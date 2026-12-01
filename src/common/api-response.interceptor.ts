import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from "@nestjs/common";
import { STATUS_CODES, type ServerResponse } from "node:http";
import { map } from "rxjs";
import type { ApiResponse } from "./api-response.js";

@Injectable()
export class ApiResponseInterceptor<T> implements NestInterceptor<
  T,
  ApiResponse<T | null>
> {
  intercept(context: ExecutionContext, next: CallHandler<T>) {
    const response = context.switchToHttp().getResponse<ServerResponse>();
    return next.handle().pipe(
      map(
        (data): ApiResponse<T | null> => ({
          statusCode: response.statusCode,
          code: "OK",
          message: STATUS_CODES[response.statusCode] ?? "OK",
          requestId: String(response.getHeader("X-Request-Id")),
          data: data ?? null,
          details: [],
        }),
      ),
    );
  }
}
