import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Post,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  ValidationPipe,
} from '@nestjs/common';
import { isVoiceEnabled } from '../settings/voice-gate.js';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiProduces, ApiTags } from '@nestjs/swagger';
import { VoiceService } from './voice.service.js';
import { VoiceGuard } from './voice.guard.js';
import { SynthesizeDto } from './synthesize.dto.js';
import { AUDIO_TYPES, MAX_AUDIO_BYTES } from './audio.validation.js';
import type { AudioUpload } from './audio.validation.js';
import { CurrentUser } from '../auth/current-user.decorator.js';

@ApiTags('Voice')
@UseGuards(VoiceGuard)
@Controller('voice')
export class VoiceController {
  constructor(@Inject(VoiceService) private readonly voice: VoiceService) {}

  private async assertVoiceEnabled(userId: string | undefined): Promise<void> {
    if (!(await isVoiceEnabled(userId))) {
      throw new ForbiddenException({ code: 'VOICE_DISABLED', message: 'Voice features are disabled.' });
    }
  }

  @Post('synthesize')
  @HttpCode(200)
  @ApiProduces('audio/mpeg')
  async synthesize(
    @CurrentUser() user: { id: string },
    @Body(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        expectedType: SynthesizeDto,
      }),
    )
    dto: SynthesizeDto,
  ) {
    await this.assertVoiceEnabled(user?.id);
    const audio = await this.voice.synthesize(dto.text, dto.voiceId, user?.id);
    return new StreamableFile(audio, {
      type: 'audio/mpeg',
      disposition: 'inline',
      length: audio.length,
    });
  }

  @Post('transcribe')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_AUDIO_BYTES, files: 1, fields: 0, parts: 2 },
      fileFilter: (_req, file, cb) =>
        cb(
          AUDIO_TYPES.includes(file.mimetype)
            ? null
            : new BadRequestException('Unsupported audio type.'),
          AUDIO_TYPES.includes(file.mimetype),
        ),
    }),
  )
  async transcribe(@CurrentUser() user: { id: string }, @UploadedFile() file: AudioUpload) {
    await this.assertVoiceEnabled(user?.id);
    return this.voice.transcribe(file, user?.id);
  }

  @Get('voices')
  @ApiProduces('application/json')
  getVoices() {
    return this.voice.getVoices();
  }
}
