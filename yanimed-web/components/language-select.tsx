"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Search } from "lucide-react";
import { useI18n } from "@/lib/i18n";

interface LanguageOption {
  code: string;
  label: string;
}

const LANGUAGES: LanguageOption[] = [
  { code: "auto", label: "Auto detect" },
  { code: "fil", label: "Filipino" },
  { code: "en", label: "English" },
  { code: "af", label: "Afrikaans" },
  { code: "sq", label: "Albanian" },
  { code: "am", label: "Amharic" },
  { code: "ar", label: "Arabic" },
  { code: "bn", label: "Bangla" },
  { code: "ca", label: "Català" },
  { code: "cs", label: "čeština" },
  { code: "da", label: "dansk" },
  { code: "de", label: "Deutsch" },
  { code: "el", label: "Ελληνικά" },
  { code: "es", label: "Español" },
  { code: "et", label: "Eesti" },
  { code: "fa", label: "فارسی" },
  { code: "fi", label: "Suomi" },
  { code: "fr", label: "Français" },
  { code: "he", label: "עברית" },
  { code: "hi", label: "हिन्दी" },
  { code: "hr", label: "Hrvatski" },
  { code: "hu", label: "Magyar" },
  { code: "id", label: "Bahasa Indonesia" },
  { code: "it", label: "Italiano" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "ms", label: "Bahasa Melayu" },
  { code: "nl", label: "Nederlands" },
  { code: "no", label: "Norsk" },
  { code: "pl", label: "Polski" },
  { code: "pt", label: "Português" },
  { code: "ro", label: "Română" },
  { code: "ru", label: "Русский" },
  { code: "sk", label: "Slovenčina" },
  { code: "sv", label: "Svenska" },
  { code: "th", label: "ไทย" },
  { code: "tr", label: "Türkçe" },
  { code: "uk", label: "Українська" },
  { code: "ur", label: "اردو" },
  { code: "vi", label: "Tiếng Việt" },
  { code: "zh", label: "中文" },
];

function languageLabel(option: LanguageOption, t: (key: string) => string): string {
  return option.code === "auto" || option.code === "en" || option.code === "fil"
    ? t(option.label)
    : option.label;
}

interface LanguageSelectProps {
  value: string;
  onChange: (code: string) => void;
}

export function LanguageSelect({ value, onChange }: LanguageSelectProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? LANGUAGES.filter((language) =>
          language.code.includes(q) || language.label.toLowerCase().includes(q) ||
          languageLabel(language, t).toLowerCase().includes(q),
        )
      : LANGUAGES;
  }, [query, t]);

  const selectedLabel = languageLabel(LANGUAGES.find((language) => language.code === value) ?? LANGUAGES[0], t);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        setQuery("");
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const selected = options.findIndex((language) => language.code === value);
    setActiveIndex(selected >= 0 ? selected : 0);
    setOpen(true);
  };

  const choose = (code: string) => {
    onChange(code);
    setOpen(false);
    setQuery("");
    triggerRef.current?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = options.length === 0 ? 0 : (activeIndex + 1) % options.length;
      setActiveIndex(next);
      optionRefs.current[next]?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const next = options.length === 0 ? 0 : (activeIndex - 1 + options.length) % options.length;
      setActiveIndex(next);
      optionRefs.current[next]?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      const picked = options[activeIndex];
      if (picked) choose(picked.code);
    }
  };

  return (
    <div className="lang-select" ref={rootRef} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className="lang-select__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggle}
      >
        {selectedLabel}
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open ? (
        <div className="lang-select__panel">
          <div className="lang-select__search">
            <Search size={15} strokeWidth={1.7} aria-hidden="true" />
            <input
              autoFocus
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              placeholder={t("Search languages")}
              aria-label={t("Search languages")}
              className="lang-select__input"
            />
          </div>

          <div role="listbox" aria-label="Language" className="lang-select__list">
            {options.length === 0 ? (
              <p className="lang-select__empty">{t("No results")}</p>
            ) : (
              options.map((language, index) => (
                <button
                  key={language.code}
                  type="button"
                  role="option"
                  aria-selected={language.code === value}
                  ref={(node) => {
                    optionRefs.current[index] = node;
                  }}
                  className={`lang-select__option${index === activeIndex ? " lang-select__option--active" : ""}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(language.code)}
                >
                  {languageLabel(language, t)}
                  {language.code === value ? (
                    <Check size={15} strokeWidth={1.9} aria-hidden="true" />
                  ) : null}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
