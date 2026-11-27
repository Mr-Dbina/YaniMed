export const ROGER_VOICE_ID = 'CwhRBWXzGAHq8TQ4Fs17';

export interface VoiceOption {
  id: string;
  label: string;
  description: string;
  providerVoiceId: string;
}

export const DEFAULT_VOICE_ID = 'breeze';

/** Friendly ids are stored in UserSettings and mapped to provider voice ids. */
export const VOICE_OPTIONS: readonly VoiceOption[] = [
  {
    id: 'breeze',
    label: 'Breeze',
    description: 'Calm, clear and easy to listen to for long study sessions.',
    providerVoiceId: ROGER_VOICE_ID,
  },
  {
    id: 'ember',
    label: 'Ember',
    description: 'Warm and expressive, ideal for reading aloud.',
    providerVoiceId: '21m00Tcm4TlvDq8ikWAM',
  },
  {
    id: 'cove',
    label: 'Cove',
    description: 'Steady and grounded, with a relaxed pace.',
    providerVoiceId: 'A2PRa3sE1k5oQaWdV0K',
  },
  {
    id: 'juniper',
    label: 'Juniper',
    description: 'Bright and friendly for short answers and explanations.',
    providerVoiceId: 'EXAVITQu4vr4xnSDxMaL',
  },
  {
    id: 'sol',
    label: 'Sol',
    description: 'Confident and energetic for focused revision.',
    providerVoiceId: 'ErXwobaYiN019PkySvjV',
  },
];

export const VOICE_IDS: string[] = VOICE_OPTIONS.map((voice) => voice.id);

export function resolveProviderVoiceId(id: string | undefined): string {
  if (!id) return VOICE_OPTIONS[0].providerVoiceId;
  const match = VOICE_OPTIONS.find((voice) => voice.id === id);
  return match?.providerVoiceId ?? id;
}

export function publicVoiceOptions(): Array<Pick<VoiceOption, 'id' | 'label' | 'description'>> {
  return VOICE_OPTIONS.map(({ id, label, description }) => ({ id, label, description }));
}
