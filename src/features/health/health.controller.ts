import { Controller, Get } from "@nestjs/common";
import { Public } from "../auth/decorators/public.decorator.js";
import { HealthService } from "./health.service.js";
import { Probe } from "./probe.decorator.js";

@Controller()
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Public()
  @Get("health")
  health() {
    return this.healthService.getStatus();
  }

  @Public()
  @Probe()
  @Get("health/live")
  live() {
    return this.healthService.getStatus();
  }

  @Public()
  @Probe()
  @Get("health/ready")
  ready() {
    return this.healthService.getReadiness();
  }
}
