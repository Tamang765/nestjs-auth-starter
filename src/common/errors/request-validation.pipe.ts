import { ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { ErrorCode } from './error-code.enum.js';
import { ApplicationError } from './application.error.js';

export class RequestValidationPipe extends ValidationPipe {
  constructor() {
    super({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      validationError: { target: false, value: false },
    });
  }

  override createExceptionFactory() {
    return (errors: ValidationError[] = []) =>
      new ApplicationError(ErrorCode.ValidationFailed, this.flattenValidationErrors(errors));
  }
}
