import { Body, Controller, Get, Post, ValidationPipe } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayNotEmpty, IsString, MaxLength } from 'class-validator';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { StorageOverviewService } from './storage-overview.service.js';

class DeleteFilesDto {
  @ArrayNotEmpty()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  documentIds!: string[];
}

@ApiTags('Storage')
@Controller('storage')
export class StorageController {
  constructor(private readonly overview: StorageOverviewService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Storage usage and the current user\'s PDF files' })
  getOverview(@CurrentUser() user: { id: string }) {
    return this.overview.overview(user.id);
  }

  @Post('files/delete')
  @ApiOperation({ summary: 'Delete owned documents and return updated usage' })
  deleteFiles(
    @CurrentUser() user: { id: string },
    @Body(new ValidationPipe({
      transform: true, whitelist: true, forbidNonWhitelisted: true,
      expectedType: DeleteFilesDto,
    })) dto: DeleteFilesDto,
  ) {
    return this.overview.deleteDocuments(user.id, dto.documentIds);
  }
}
