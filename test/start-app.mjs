import { bootstrap } from '../dist/main.js';

bootstrap().then(app => {
  process.send({ port: app.getHttpServer().address().port });
});
