import { Module } from "@nestjs/common";
import { HealthController } from "./health.controller.js";
import { HealthService } from "./health.service.js";
import { ReadinessService, readinessState } from "./readiness.service.js";

@Module({ controllers: [HealthController], providers: [HealthService, { provide: ReadinessService, useValue: readinessState }] })
export class HealthModule {}
