export interface VoicePreferences {
  voiceId: string;
  voiceLanguage: string;
}

type PreferencesResolver = (userId: string) => Promise<VoicePreferences | null>;

let resolver: PreferencesResolver | null = null;

/** Registered by SettingsService at boot; keeps Prisma out of VoiceModule. */
export function registerVoicePreferences(check: PreferencesResolver): void {
  resolver = check;
}

export async function getVoicePreferences(userId: string | undefined): Promise<VoicePreferences | null> {
  if (!resolver || !userId) return null;
  try {
    return await resolver(userId);
  } catch {
    return null;
  }
}
