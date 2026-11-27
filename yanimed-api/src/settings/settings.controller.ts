import { Body, Controller, Get, Patch, ValidationPipe } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SettingsService } from './settings.service.js';
import { UpdateSettingsDto } from './settings.dto.js';

@ApiTags('Settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @ApiOperation({ summary: "Get the current user's preferences" })
  get(@CurrentUser() user: { id: string }) {
    return this.settings.getOrCreate(user.id);
  }

  @Patch()
  @ApiOperation({ summary: 'Partially update the current user\'s preferences' })
  update(
    @CurrentUser() user: { id: string },
    @Body(new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      expectedType: UpdateSettingsDto,
    })) dto: UpdateSettingsDto,
  ) {
    return this.settings.update(user.id, dto);
  }
}
