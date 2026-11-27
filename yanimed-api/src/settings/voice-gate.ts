type VoiceGate = (userId: string) => Promise<boolean>;

let gate: VoiceGate | null = null;

/** Registered by SettingsService at boot, so no Prisma import leaks into VoiceModule. */
export function registerVoiceGate(check: VoiceGate): void {
  gate = check;
}

export async function isVoiceEnabled(userId: string | undefined): Promise<boolean> {
  if (!gate || !userId) return true;
  try {
    return await gate(userId);
  } catch {
    return true;
  }
}
