import {
  Controller,
  Get,
  Inject,
  Query,
  ValidationPipe,
  type Type,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { AnalyticsQueryDto, type AnalyticsSummaryResponse } from './analytics.dto.js';
import { AnalyticsService } from './analytics.service.js';

function validated(expectedType: Type<unknown>): ValidationPipe {
  return new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    expectedType,
  });
}

@ApiTags('Analytics')
@Controller('analytics')
export class AnalyticsController {
  constructor(@Inject(AnalyticsService) private readonly analytics: AnalyticsService) {}

  @Get('summary')
  @ApiOperation({
    summary: 'Get analytics summary with optional subject, topic, and date range filters',
  })
  async summary(
    @CurrentUser() user: { id: string },
    @Query(validated(AnalyticsQueryDto)) query: AnalyticsQueryDto,
  ): Promise<AnalyticsSummaryResponse> {
    return this.analytics.getSummary(query, user.id);
  }
}