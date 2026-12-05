import { Injectable } from "@nestjs/common";

@Injectable()
export class ReadinessService {
  private draining = false;

  startDraining() {
    this.draining = true;
  }

  get isDraining() {
    return this.draining;
  }
}

export const readinessState = new ReadinessService();
