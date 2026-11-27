import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { VOICE_IDS } from '../voice/voices.js';

export const LANGUAGES = [
  'auto', 'en', 'fil', 'af', 'sq', 'am', 'ar', 'az', 'bg', 'bn', 'ca', 'cs', 'da',
  'de', 'el', 'es', 'et', 'fa', 'fi', 'fr', 'he', 'hi', 'hr', 'hu', 'id',
  'is', 'it', 'ja', 'ko', 'lt', 'lv', 'ms', 'nl', 'no', 'pl', 'pt', 'ro',
  'ru', 'sk', 'sl', 'sr', 'sv', 'sw', 'ta', 'th', 'tl', 'tr', 'uk', 'ur',
  'vi', 'zh',
];

export class UpdateSettingsDto {
  @IsOptional()
  @IsIn(LANGUAGES)
  language?: string;

  @IsOptional()
  @IsBoolean()
  notifyResponses?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyTasks?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyUsage?: boolean;

  @IsOptional()
  @IsBoolean()
  enableMemory?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  customInstructions?: string | null;

  @IsOptional()
  @IsBoolean()
  referenceRecordHistory?: boolean;

  @IsOptional()
  @IsBoolean()
  yanimedVoice?: boolean;

  @IsOptional()
  @IsBoolean()
  librarySearch?: boolean;

  @IsOptional()
  @IsBoolean()
  connectorSearch?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  memoryNotes?: string | null;

  @IsOptional()
  @IsIn(VOICE_IDS)
  voiceId?: string;

  @IsOptional()
  @IsIn(LANGUAGES)
  voiceLanguage?: string;

  @IsOptional()
  @IsBoolean()
  enableDictation?: boolean;
}
