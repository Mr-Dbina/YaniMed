"use client";

import { SettingRow } from "@/components/settings/setting-row";
import { LanguageSelect } from "@/components/language-select";
import { useI18n } from "@/lib/i18n";
import { useSettings } from "@/lib/settings-context";

export default function GeneralSettingsPage() {
  const { settings, update } = useSettings();
  const { t } = useI18n();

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
    </>
  );
}
