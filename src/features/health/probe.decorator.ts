import { SetMetadata } from "@nestjs/common";

export const PROBE = "health.probe";

export const Probe = () => SetMetadata(PROBE, true);
