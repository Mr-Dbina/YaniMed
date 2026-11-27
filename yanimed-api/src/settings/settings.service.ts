import { Inject, Injectable } from '@nestjs/common';
import type { UserSettings } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateSettingsDto } from './settings.dto.js';
import { registerVoiceGate } from './voice-gate.js';
import { registerVoicePreferences } from './voice-preferences.js';

@Injectable()
export class SettingsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {
    registerVoiceGate(async (userId) => (await this.find(userId))?.yanimedVoice !== false);
    registerVoicePreferences(async (userId) => {
      const settings = await this.find(userId);
      return settings
        ? { voiceId: settings.voiceId, voiceLanguage: settings.voiceLanguage }
        : null;
    });
  }

  /** Returns stored preferences, creating the default row on first use. */
  async getOrCreate(userId: string): Promise<UserSettings> {
    return this.prisma.userSettings.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });
  }

  /** Read-only lookup for callers that must not create rows as a side effect. */
  find(userId: string): Promise<UserSettings | null> {
    return this.prisma.userSettings.findUnique({ where: { userId } });
  }

  async update(userId: string, patch: UpdateSettingsDto): Promise<UserSettings> {
    await this.getOrCreate(userId);
    const data: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined) data[key] = value;
    }
    return this.prisma.userSettings.update({ where: { userId }, data });
  }
}
