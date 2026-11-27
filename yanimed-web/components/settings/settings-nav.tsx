"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, ChevronRight, Search } from "lucide-react";
import { settingsItems } from "@/components/settings/settings-items";
import { useI18n } from "@/lib/i18n";
import {
  getLastNonSettingsPath,
  rememberNonSettingsPath,
} from "@/lib/settings-context";

export function SettingsNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const [query, setQuery] = useState("");

  useEffect(() => {
    rememberNonSettingsPath(pathname);
  }, [pathname]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? settingsItems.filter((item) => t(item.label).toLowerCase().includes(q))
      : settingsItems;
  }, [query, t]);

  const handleBack = () => {
    router.push(getLastNonSettingsPath());
  };

  return (
    <nav className="settings-nav">
      <button
        type="button"
        className="settings-nav__back-btn"
        onClick={handleBack}
        aria-label={t("Back to app")}
      >
        <ArrowLeft size={18} strokeWidth={1.7} aria-hidden="true" />
        <span className="settings-nav__back-label">{t("Back")}</span>
      </button>

      {/* Mobile menu header: round back, centered title, matching spacer. */}
      <div className="settings-nav__mobile-top">
        <button type="button" className="settings-nav__icon-btn" onClick={handleBack} aria-label={t("Back")}>
          <ArrowLeft size={18} strokeWidth={1.7} aria-hidden="true" />
        </button>
        <span className="settings-nav__title">{t("Settings")}</span>
        <span className="settings-nav__spacer" aria-hidden="true" />
      </div>

      <div className="settings-nav__search">
        <Search size={15} strokeWidth={1.7} aria-hidden="true" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Search settings")}
          aria-label={t("Search settings")}
          className="settings-nav__search-input"
        />
      </div>

      <p className="settings-nav__group">{t("Personal")}</p>

      <div className="settings-nav__items">
        {filtered.length === 0 ? (
          <p className="settings-nav__empty">{t("No results")}</p>
        ) : (
          filtered.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={true}
                className={`settings-nav__item nav-item${active ? " settings-nav__item--active" : ""}`}
                aria-current={active ? "page" : undefined}
                data-active={active}
              >
                <span className="nav-icon">
                  <Icon size={20} strokeWidth={1.7} className="sidebar__icon" aria-hidden="true" />
                </span>
                <span className="settings-nav__label">{t(item.label)}</span>
                <ChevronRight
                  size={17}
                  strokeWidth={1.7}
                  className="settings-nav__chevron"
                  aria-hidden="true"
                />
              </Link>
            );
          })
        )}
      </div>
    </nav>
  );
}
