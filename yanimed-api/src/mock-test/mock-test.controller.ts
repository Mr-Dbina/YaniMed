import { Controller, Get, UseGuards } from '@nestjs/common';
import { MockTestGuard } from './mock-test.guard.js';
import { MockTestHealthService } from './health.service.js';

@UseGuards(MockTestGuard)
@Controller('mock-test')
export class MockTestController {
  constructor(private readonly health: MockTestHealthService) {}

  @Get('health')
  healthCheck() {
    return this.health.report();
  }
}
