import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StorageController } from './storage.controller.js';
import { StorageOverviewService } from './storage-overview.service.js';
import { StorageService } from './storage.service.js';

@Module({
  imports: [ConfigModule, PrismaModule],
  controllers: [StorageController],
  providers: [StorageService, StorageOverviewService],
  exports: [StorageService, StorageOverviewService],
})
export class StorageModule {}
