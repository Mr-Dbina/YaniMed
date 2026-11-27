"use client";

import { SettingRow } from "@/components/settings/setting-row";
import { Toggle } from "@/components/settings/toggle";
import { useI18n } from "@/lib/i18n";
import { useSettings } from "@/lib/settings-context";

type NotificationKey = "notifyResponses" | "notifyTasks" | "notifyUsage";

export default function NotificationsSettingsPage() {
  const { settings, update } = useSettings();
  const { t } = useI18n();

  const rows: Array<{
    key: NotificationKey;
    label: string;
    description: string;
  }> = [
    {
      key: "notifyResponses",
      label: t("Responses"),
      description: t("Get notified when YaniMed finishes a request that takes time, such as research or AI-generated explanations."),
    },
    {
      key: "notifyTasks",
      label: t("Tasks"),
      description: t("Get notified when tasks you've created have important status updates, such as when they start, finish, or fail."),
    },
    {
      key: "notifyUsage",
      label: t("Usage"),
      description: t("Get notified when your YaniMed usage limit is reached or resets."),
    },
  ];

  return (
    <>
      <h1 className="settings-page-title">{t("Notifications")}</h1>

      <div className="setting-card">
        {rows.map((row) => {
          const checked = settings[row.key] === true;
          return (
            <SettingRow key={row.key} label={row.label} description={row.description}>
              <Toggle
                label={row.label}
                variant="pink"
                checked={checked}
                onChange={(next) => { void update({ [row.key]: next }); }}
              />
            </SettingRow>
          );
        })}
      </div>
    </>
  );
}
