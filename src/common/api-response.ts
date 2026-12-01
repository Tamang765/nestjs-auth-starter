import type { ErrorCode } from "./errors/error-code.enum.js";

export type ApiResponse<T> = {
  statusCode: number;
  message: string;
  requestId: string;
} & (
| { code: "OK"; data: T; details: [] }
  | { code: ErrorCode; data: null; details: string[] }
);
