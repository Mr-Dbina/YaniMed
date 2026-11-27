import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { UsageNotificationService } from './usage-notification.service.js';

@Module({
  imports: [PrismaModule, SettingsModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, UsageNotificationService],
  exports: [NotificationsService, UsageNotificationService],
})
export class NotificationsModule {}
