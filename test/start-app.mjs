import { Controller, Get, Module } from '@nestjs/common';
import { AppModule } from '../dist/app.module.js';
import { Public } from '../dist/features/auth/decorators/public.decorator.js';
import { bootstrap } from '../dist/main.js';
import { OAuth2Client } from 'google-auth-library';
import { setTimeout as delay } from 'node:timers/promises';
import { DataSource } from 'typeorm';

// Test-only fixture replaces networked Google certificate verification; production uses the real library.
if (process.env.GOOGLE_TEST_VERIFIER === 'true') {
  OAuth2Client.prototype.verifyIdToken = async ({ idToken, audience }) => {
    if (!audience.includes('test-web-client') || !idToken.startsWith('fixture.'))
      throw new Error('Invalid test ID token');
    const payload = JSON.parse(Buffer.from(idToken.slice(8), 'base64url').toString());
    return { getPayload: () => payload };
  };
}

let app;
class FailureController {
  fail() { throw new Error('private failure detail'); }
  async failAsync() { await Promise.resolve(); throw new Error('private async failure detail'); }
  large() { return { content: 'a'.repeat(4096) }; }
  async slow() {
    process.send({ slowStarted: true });
    await delay(400);
    await app.get(DataSource).query('SELECT 1');
    return { completed: true };
  }
}
Controller('_test')(FailureController);
const descriptor = Object.getOwnPropertyDescriptor(FailureController.prototype, 'fail');
Get('failure')(FailureController.prototype, 'fail', descriptor);
Public()(FailureController.prototype, 'fail', descriptor);
for (const [method, path] of [['failAsync', 'failure-async'], ['large', 'large']]) {
  const handler = Object.getOwnPropertyDescriptor(FailureController.prototype, method);
  Get(path)(FailureController.prototype, method, handler);
  Public()(FailureController.prototype, method, handler);
}
const slowDescriptor = Object.getOwnPropertyDescriptor(FailureController.prototype, 'slow');
Get('slow')(FailureController.prototype, 'slow', slowDescriptor);
Public()(FailureController.prototype, 'slow', slowDescriptor);

class TestModule {}
Module({ imports: [AppModule], controllers: [FailureController] })(TestModule);

app = await bootstrap(TestModule);
process.send({ port: app.getHttpServer().address().port });
