import { Module } from "@nestjs/common";
import { APP_FILTER, APP_INTERCEPTOR } from "@nestjs/core";
import { createObserveModule } from "@nestjs/observe";
import { TypeOrmModule } from "@nestjs/typeorm";
import { ApiResponseInterceptor } from "./common/api-response.interceptor.js";
import { HttpErrorFilter } from "./common/errors/http-error.filter.js";
import { databaseOptions } from "./database/options.js";
import { AuthModule } from "./features/auth/auth.module.js";
import { HealthModule } from "./features/health/health.module.js";
import { RateLimitModule } from "./features/rate-limit/rate-limit.module.js";

const { ObserveModule, ObserveInstrument } = createObserveModule();
export { ObserveInstrument };
export const observeEnabled = Boolean(
  process.env.OBSERVE_APP_KEY && process.env.OBSERVE_APP_SECRET,
);

@Module({
  imports: [
    ObserveModule.forRoot({
      serviceId: "nest-node-auth-starter",
      enabled: observeEnabled,
      http: { capture: false },
      outgoing: { database: false },
      forwardLogs: false,
    }),
    TypeOrmModule.forRootAsync({ useFactory: databaseOptions }),
    RateLimitModule,
    AuthModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: HttpErrorFilter },
    { provide: APP_INTERCEPTOR, useClass: ApiResponseInterceptor },
  ],
})
export class AppModule {}
