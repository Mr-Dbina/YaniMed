"use client";

import { useState } from "react";
import { SettingRow } from "@/components/settings/setting-row";
import { LanguageSelect } from "@/components/language-select";
import { clearAllChatSessions } from "@/lib/chat-storage";
import { useI18n } from "@/lib/i18n";
import { useSettings } from "@/lib/settings-context";

export default function GeneralSettingsPage() {
  const { settings, update } = useSettings();
  const { t } = useI18n();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmClear = async () => {
    setBusy(true);
    setError(null);
    try {
      await clearAllChatSessions();
      setConfirmOpen(false);
    } catch {
      setError("Could not clear chat history. Please try again.");
      setConfirmOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1 className="settings-page-title">{t("General")}</h1>

      <div className="setting-card">
        <SettingRow
          label={t("App language")}
          description={t("Choose the language used in menus and controls.")}
        >
          <LanguageSelect
            value={settings.language}
            onChange={(language) => { void update({ language }); }}
          />
        </SettingRow>
      </div>

      <h2 className="setting-section-title">{t("Data & Privacy")}</h2>
      <div className="setting-card">
        <SettingRow
          label={t("Clear chat history")}
          description={t("Remove saved Recents and search history from this device.")}
        >
          <button
            type="button"
            className="setting-danger-button"
            disabled={busy}
            onClick={() => setConfirmOpen(true)}
          >
            {t("Clear all")}
          </button>
        </SettingRow>
        {error ? <p role="alert" className="setting-card__footnote">{error}</p> : null}
      </div>

      {confirmOpen ? (
        <div className="confirm-backdrop" onClick={() => setConfirmOpen(false)}>
          <div
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-chat-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="clear-chat-title">{t("Clear all chat history?")}</h3>
            <p>
              {t("This removes all saved Recents and search history on this device. Your subjects and PDFs will not be affected.")}
            </p>
            <div className="confirm-actions">
              <button type="button" onClick={() => setConfirmOpen(false)}>{t("Cancel")}</button>
              <button
                type="button"
                className="confirm"
                disabled={busy}
                onClick={() => { void confirmClear(); }}
              >
                {t("Clear history")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
