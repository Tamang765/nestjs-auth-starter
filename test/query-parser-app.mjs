import { Controller, Get, Module, Query } from '@nestjs/common';
import { bootstrap } from '../dist/main.js';

class QueryParserController {
  read(query) { return query; }
}
Controller('query-parser')(QueryParserController);
const descriptor = Object.getOwnPropertyDescriptor(QueryParserController.prototype, 'read');
Get()(QueryParserController.prototype, 'read', descriptor);
Query()(QueryParserController.prototype, 'read', 0);

class QueryParserTestModule {}
Module({ controllers: [QueryParserController] })(QueryParserTestModule);

const app = await bootstrap(QueryParserTestModule);
process.send({ port: app.getHttpServer().address().port });
