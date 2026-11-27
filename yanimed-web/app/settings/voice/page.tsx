"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Eye,
  Pause,
  Pencil,
  Play,
  Save,
  Trash2,
  Volume2,
} from "lucide-react";
import { SettingRow } from "@/components/settings/setting-row";
import { Toggle } from "@/components/settings/toggle";
import { LanguageSelect } from "@/components/language-select";
import { useI18n } from "@/lib/i18n";
import { useSettings } from "@/lib/settings-context";
import { fetchWithAuth } from "@/lib/api";
import {
  deleteRecording,
  listRecordings,
  updateRecording,
  type RecentRecording,
} from "@/lib/recent-recordings";

interface VoiceOption {
  id: string;
  label: string;
  description: string;
}

const FALLBACK_VOICES: VoiceOption[] = [
  { id: "breeze", label: "Breeze", description: "Calm, clear and easy to listen to." },
  { id: "ember", label: "Ember", description: "Warm and expressive." },
  { id: "cove", label: "Cove", description: "Steady and grounded." },
  { id: "juniper", label: "Juniper", description: "Bright and friendly." },
  { id: "sol", label: "Sol", description: "Confident and energetic." },
];

const PREVIEW_TEXT = "This is a short preview of my voice.";

export default function VoiceSettingsPage() {
  const { settings, update } = useSettings();
  const { t } = useI18n();
  const [voices, setVoices] = useState<VoiceOption[]>(FALLBACK_VOICES);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recordings, setRecordings] = useState<RecentRecording[]>([]);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [transcriptId, setTranscriptId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const voiceRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchWithAuth("/voice/voices")
      .then(async (response) => {
        if (!response.ok) throw new Error("Voice list unavailable");
        const data = (await response.json()) as VoiceOption[];
        if (!cancelled && Array.isArray(data) && data.length > 0) setVoices(data);
      })
      .catch(() => undefined);
    void listRecordings()
      .then((items) => { if (!cancelled) setRecordings(items); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!voiceOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!voiceRef.current?.contains(event.target as Node)) setVoiceOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setVoiceOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [voiceOpen]);

  useEffect(() => () => {
    audioRef.current?.pause();
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  const selectedVoice = voices.find((voice) => voice.id === settings.voiceId) ?? voices[0];

  const chooseVoice = useCallback(async (id: string) => {
    setVoiceOpen(false);
    setError(null);
    try {
      await update({ voiceId: id });
    } catch {
      setError("Could not save the voice. Try again.");
    }
  }, [update]);

  const preview = useCallback(async () => {
    if (previewing) return;
    setPreviewing(true);
    setError(null);
    try {
      const response = await fetchWithAuth("/voice/synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: PREVIEW_TEXT,
          voiceId: settings.voiceId || "breeze",
        }),
      });
      if (!response.ok) throw new Error("Preview unavailable. Try again.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Preview unavailable. Try again.");
    } finally {
      setPreviewing(false);
    }
  }, [previewing, settings.voiceId]);

  const togglePlayback = (recording: RecentRecording) => {
    if (playingId === recording.id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    audioRef.current?.pause();
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    const url = URL.createObjectURL(recording.blob);
    urlRef.current = url;
    const audio = new Audio(url);
    audio.onended = () => setPlayingId(null);
    audioRef.current = audio;
    void audio.play()
      .then(() => setPlayingId(recording.id))
      .catch(() => setError("Playback unavailable."));
  };

  const saveRename = async (recording: RecentRecording) => {
    const title = renameDraft.trim();
    setRenamingId(null);
    if (!title || title === recording.title) return;
    try {
      await updateRecording(recording.id, { title });
      setRecordings((current) =>
        current.map((item) => item.id === recording.id ? { ...item, title } : item),
      );
    } catch {
      setError("Could not rename the recording.");
    }
  };

  const toggleSaved = async (recording: RecentRecording) => {
    const saved = !recording.saved;
    try {
      await updateRecording(recording.id, { saved });
      setRecordings((current) =>
        current.map((item) => item.id === recording.id ? { ...item, saved } : item),
      );
    } catch {
      setError("Could not update the recording.");
    }
  };

  const remove = async (recording: RecentRecording) => {
    try {
      await deleteRecording(recording.id);
      setRecordings((current) => current.filter((item) => item.id !== recording.id));
    } catch {
      setError("Could not delete the recording.");
    }
  };

  return (
    <>
      <h1 className="settings-page-title">{t("Voice")}</h1>
      {error ? <p className="voice-error" role="alert">{error}</p> : null}

      <div className="setting-card">
        <SettingRow
          label={t("Voice")}
          description={t("Choose the voice used for spoken answers and read aloud.")}
        >
          <div className="voice-controls">
            <div className="voice-select-wrap" ref={voiceRef}>
              <button
                type="button"
                className="setting-pill setting-pill--select"
                aria-haspopup="listbox"
                aria-expanded={voiceOpen}
                onClick={() => setVoiceOpen((open) => !open)}
              >
                {selectedVoice?.label ?? "Breeze"}
                <ChevronDown size={15} aria-hidden="true" />
              </button>
              {voiceOpen ? (
                <div className="voice-menu" role="listbox">
                  {voices.map((voice) => (
                    <button
                      key={voice.id}
                      type="button"
                      role="option"
                      aria-selected={voice.id === settings.voiceId}
                      className={`voice-option${voice.id === settings.voiceId ? " active" : ""}`}
                      onClick={() => { void chooseVoice(voice.id); }}
                    >
                      <span>
                        <strong>{voice.label}</strong>
                        <small>{voice.description}</small>
                      </span>
                      {voice.id === settings.voiceId ? <Check size={15} aria-hidden="true" /> : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <button
              type="button"
              className="voice-preview"
              disabled={previewing}
              onClick={() => { void preview(); }}
            >
              <Volume2 size={16} aria-hidden="true" />
              {previewing ? t("Previewing…") : t("Preview")}
            </button>
          </div>
        </SettingRow>

        <SettingRow
          label={t("Language")}
          description={t("Used for voice recognition and spoken answers.")}
        >
          <LanguageSelect
            value={settings.voiceLanguage}
            onChange={(voiceLanguage) => { void update({ voiceLanguage }); }}
          />
        </SettingRow>

        <SettingRow
          label={t("Enable Dictation")}
          description={t("Show the microphone button in the chat composer.")}
        >
          <Toggle
            label={t("Enable Dictation")}
            variant="pink"
            checked={settings.enableDictation}
            onChange={(enableDictation) => { void update({ enableDictation }); }}
          />
        </SettingRow>
      </div>

      <h2 className="setting-section-title">{t("Recent recordings")}</h2>
      <p className="setting-section-description">
        {t("Your last 20 recordings are saved on this device.")}
      </p>

      <div className="setting-card recording-list">
        {recordings.length === 0 ? (
          <p className="recording-empty">{t("No recordings yet.")}</p>
        ) : (
          recordings.map((recording) => (
            <div key={recording.id} className="recording-row">
              <div className="recording-info">
                {renamingId === recording.id ? (
                  <input
                    className="recording-rename"
                    aria-label={t("Rename")}
                    value={renameDraft}
                    autoFocus
                    onChange={(event) => setRenameDraft(event.target.value)}
                    onBlur={() => { void saveRename(recording); }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void saveRename(recording);
                      if (event.key === "Escape") setRenamingId(null);
                    }}
                  />
                ) : (
                  <span className="recording-title">{recording.title}</span>
                )}
                <span className="recording-meta">
                  {new Date(recording.createdAt).toLocaleDateString(undefined, {
                    month: "short", day: "numeric", year: "numeric",
                  })}
                  {" · "}{recording.duration}
                </span>
                {transcriptId === recording.id && recording.transcript ? (
                  <p className="recording-transcript">{recording.transcript}</p>
                ) : null}
              </div>
              <div className="recording-actions">
                <button type="button" aria-label={playingId === recording.id ? t("Pause") : t("Play")}
                  title={playingId === recording.id ? t("Pause") : t("Play")}
                  onClick={() => togglePlayback(recording)}>
                  {playingId === recording.id ? <Pause size={17} /> : <Play size={17} />}
                </button>
                {recording.transcript ? (
                  <button type="button" aria-label={t("View transcript")} title={t("View transcript")}
                    onClick={() => setTranscriptId((id) => id === recording.id ? null : recording.id)}>
                    <Eye size={17} />
                  </button>
                ) : null}
                <button type="button" aria-label={t("Rename")} title={t("Rename")}
                  onClick={() => { setRenamingId(recording.id); setRenameDraft(recording.title); }}>
                  <Pencil size={17} />
                </button>
                <button type="button" aria-label={recording.saved ? t("Unsave") : t("Save")}
                  title={recording.saved ? t("Unsave") : t("Save")}
                  onClick={() => { void toggleSaved(recording); }}>
                  <Save size={17} />
                </button>
                <button type="button" className="danger" aria-label={t("Delete")} title={t("Delete")}
                  onClick={() => { void remove(recording); }}>
                  <Trash2 size={17} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}
