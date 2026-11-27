import { Transform } from 'class-transformer';
import {
  IsIn,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ROGER_VOICE_ID, VOICE_IDS } from './voices.js';

export { ROGER_VOICE_ID };

const ALLOWED_VOICE_IDS = [...VOICE_IDS, ROGER_VOICE_ID];

export class SynthesizeDto {
  @ApiProperty({ maxLength: 2000 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  text!: string;

  @ApiPropertyOptional({ enum: ALLOWED_VOICE_IDS, default: 'breeze' })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @IsIn(ALLOWED_VOICE_IDS)
  voiceId?: string;
}
