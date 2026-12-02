import { Controller, Get, Module } from '@nestjs/common';
import { createObserveModule } from '@nestjs/observe';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module.js';
import { Public } from './auth/guard.js';
import { databaseOptions } from './database/options.js';

const { ObserveModule, ObserveInstrument } = createObserveModule();
export { ObserveInstrument };
export const observeEnabled = Boolean(process.env.OBSERVE_APP_KEY && process.env.OBSERVE_APP_SECRET);

@Controller()
class HealthController {
  @Public()
  @Get('health')
  health() { return { status: 'ok' }; }
}

@Module({
  imports: [
    ObserveModule.forRoot({
      serviceId: 'nest-node-auth-starter',
      enabled: observeEnabled,
      http: { capture: false },
      outgoing: { database: false },
      forwardLogs: false,
    }),
    TypeOrmModule.forRootAsync({ useFactory: databaseOptions }),
    AuthModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
