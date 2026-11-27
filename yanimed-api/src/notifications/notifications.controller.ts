import {
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  ValidationPipe,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { NotificationsService } from './notifications.service.js';

class ListNotificationsQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'Recent notifications and unread count' })
  list(
    @CurrentUser() user: { id: string },
    @Query(new ValidationPipe({ transform: true, whitelist: true, expectedType: ListNotificationsQuery })) query: ListNotificationsQuery,
  ) {
    return this.notifications.list(user.id, query.limit ?? 50);
  }

  @Post('read-all')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark every notification as read' })
  async readAll(@CurrentUser() user: { id: string }) {
    return { marked: await this.notifications.markAllRead(user.id) };
  }

  @Post(':id/read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark one notification as read' })
  async read(
    @CurrentUser() user: { id: string },
    @Param('id') id: string,
  ) {
    return { ok: await this.notifications.markRead(user.id, id) };
  }
}
