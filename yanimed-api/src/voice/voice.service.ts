import { Injectable } from '@nestjs/common';
import { getVoicePreferences } from '../settings/voice-preferences.js';
import {
  DEFAULT_VOICE_ID,
  publicVoiceOptions,
  resolveProviderVoiceId,
} from './voices.js';
import type { AudioUpload } from './audio.validation.js';
import type {
  SpeechToTextProvider,
  TextToSpeechProvider,
} from './providers/provider.js';
import {
  ElevenLabsSttProvider,
  ElevenLabsTtsProvider,
} from './providers/elevenlabs.provider.js';
import {
  VoiceStudioSttProvider,
  VoiceStudioTtsProvider,
} from './providers/voicestudio.provider.js';

/**
 * Provider selection is fixed when the module is created, so a request can
 * never half-switch providers. VOICE_PROVIDER defaults to elevenlabs, which
 * keeps the original behaviour until the flag is flipped.
 */
@Injectable()
export class VoiceService {
  private readonly tts: TextToSpeechProvider;
  private readonly stt: SpeechToTextProvider;

  constructor() {
    const local = process.env.VOICE_PROVIDER?.trim().toLowerCase() === 'local';
    this.tts = local ? new VoiceStudioTtsProvider() : new ElevenLabsTtsProvider();
    this.stt = local ? new VoiceStudioSttProvider() : new ElevenLabsSttProvider();
  }

  get provider(): string {
    return this.tts.name;
  }

  getVoices(): Array<{ id: string; label: string; description: string }> {
    return publicVoiceOptions();
  }

  async synthesize(
    text: string,
    voiceId?: string,
    userId?: string,
  ): Promise<Buffer> {
    const preferences = userId ? await getVoicePreferences(userId) : null;
    const selected = voiceId ?? preferences?.voiceId ?? DEFAULT_VOICE_ID;
    return this.tts.synthesize(
      text,
      resolveProviderVoiceId(selected),
      preferences?.voiceLanguage,
    );
  }

  async transcribe(file: AudioUpload, userId?: string): Promise<{ text: string }> {
    const preferences = userId ? await getVoicePreferences(userId) : null;
    return this.stt.transcribe(file, preferences?.voiceLanguage);
  }
}
