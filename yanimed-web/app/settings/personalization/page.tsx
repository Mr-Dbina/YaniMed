"use client";

import { useState } from "react";
import { SettingRow } from "@/components/settings/setting-row";
import { Toggle } from "@/components/settings/toggle";
import { useI18n } from "@/lib/i18n";
import { useSettings } from "@/lib/settings-context";
import type { SettingsPatch } from "@/lib/settings-api";

type ToggleKey =
  | "enableMemory"
  | "referenceRecordHistory"
  | "yanimedVoice"
  | "librarySearch"
  | "connectorSearch";

export default function PersonalizationSettingsPage() {
  const { settings, update } = useSettings();
  const { t } = useI18n();
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [draftInstructions, setDraftInstructions] = useState("");
  const [saving, setSaving] = useState(false);

  const toggles: Array<{ key: ToggleKey; label: string; description: string }> = [
    {
      key: "enableMemory",
      label: t("Enable memory"),
      description: "Let YaniMed personalize your experience based on your chat and files.",
    },
    {
      key: "referenceRecordHistory",
      label: t("Reference record history"),
      description: "Let YaniMed reference all previous recording transcripts and notes when responding.",
    },
    {
      key: "yanimedVoice",
      label: t("YaniMed Voice"),
      description: "Enable Voice in YaniMed",
    },
    {
      key: "librarySearch",
      label: "Library search",
      description: "Allow YaniMed to automatically search Library files for answers",
    },
    {
      key: "connectorSearch",
      label: t("Connector search"),
      description: "Let YaniMed automatically search connected sources for answers",
    },
  ];

  const openInstructions = () => {
    setDraftInstructions(settings.customInstructions ?? "");
    setInstructionsOpen(true);
  };

  const saveInstructions = async () => {
    setSaving(true);
    try {
      await update({ customInstructions: draftInstructions.trim() || null });
      setInstructionsOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const saveToggle = (patch: SettingsPatch) => {
    void update(patch);
  };

  return (
    <>
      <h1 className="settings-page-title">{t("Personalization")}</h1>

      <div className="setting-card">
        {toggles.slice(0, 1).map(row => (
          <SettingRow key={row.key} label={row.label} description={row.description}>
            <Toggle
              label={row.label}
              variant="dark"
              checked={settings[row.key] === true}
              onChange={next => saveToggle({ [row.key]: next })}
            />
          </SettingRow>
        ))}
      </div>

      <h2 className="setting-section-title">{t("Custom instructions")}</h2>
      <div className="setting-card">
        <SettingRow
          label="YaniMed"
          description="Give YaniMed extra instructions and context for all chats."
        >
          <button type="button" className="setting-pill" onClick={openInstructions}>
            {settings.customInstructions ? "Edit" : "Add"}
          </button>
        </SettingRow>
      </div>

      <h2 className="setting-section-title">Capabilities</h2>
      <div className="setting-card">
        {toggles.slice(1).map(row => (
          <SettingRow key={row.key} label={row.label} description={row.description}>
            <Toggle
              label={row.label}
              variant="dark"
              checked={settings[row.key] === true}
              onChange={next => saveToggle({ [row.key]: next })}
            />
          </SettingRow>
        ))}
      </div>

      {instructionsOpen ? (
        <div className="confirm-backdrop" onClick={() => setInstructionsOpen(false)}>
          <div
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="custom-instructions-title"
            onClick={event => event.stopPropagation()}
          >
            <h3 id="custom-instructions-title">{t("Custom instructions")}</h3>
            <p>Set the tone, language, style, length, and formatting YaniMed should use.</p>
            <textarea
              className="custom-instructions-input"
              aria-label={t("Custom instructions")}
              value={draftInstructions}
              maxLength={8000}
              rows={8}
              onChange={event => setDraftInstructions(event.target.value)}
            />
            <div className="confirm-actions">
              <button type="button" onClick={() => setInstructionsOpen(false)}>{t("Cancel")}</button>
              <button type="button" className="confirm confirm--save" disabled={saving} onClick={() => { void saveInstructions(); }}>
                {t("Save")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
