"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronRight,
  Download,
  Grid2X2,
  List,
  Search,
  Trash2,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { formatBytes } from "@/lib/format";
import {
  deleteStorageFiles,
  getStorageOverview,
  type StorageFile,
  type StorageOverview,
} from "@/lib/settings-api";

type SortMode = "recent" | "name" | "size";
type ViewMode = "list" | "grid";

const subscribeMounted = () => () => {};

const SORT_OPTIONS: Array<{ mode: SortMode; label: string }> = [
  { mode: "recent", label: "Recently added" },
  { mode: "name", label: "Name (alphabetical order)" },
  { mode: "size", label: "Files (largest to smallest)" },
];

function PdfIcon() {
  return (
    <span className="pdf-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M6 2.8h8l4 4V21H6z" strokeLinejoin="round" />
        <path d="M14 2.8v4h4M8.5 14.5h7M8.5 17.5h5" strokeLinecap="round" />
        <text x="7.2" y="12.2" fontSize="5.5" fill="currentColor" stroke="none" fontWeight="700">PDF</text>
      </svg>
    </span>
  );
}

interface StorageState {
  overview: StorageOverview | null;
  error: string | null;
}

const EMPTY_STATE: StorageState = { overview: null, error: null };
const STORAGE_CACHE_KEY = "yanimed:storage-overview-cache";

function readCachedStorage(): StorageState {
  if (typeof window === "undefined") return EMPTY_STATE;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_CACHE_KEY);
    if (!raw) return EMPTY_STATE;
    const parsed = JSON.parse(raw) as StorageState;
    const overview = parsed?.overview;
    if (
      !overview ||
      !Array.isArray(overview.files) ||
      typeof overview.usedBytes !== "number" ||
      typeof overview.limitBytes !== "number"
    ) {
      return EMPTY_STATE;
    }
    return { overview, error: null };
  } catch {
    return EMPTY_STATE;
  }
}

let storageSnapshot: StorageState = readCachedStorage();
let loadingStorage = false;
const storageListeners = new Set<() => void>();

function publishStorage(next: StorageState): void {
  storageSnapshot = next;
  try {
    if (next.overview) {
      window.sessionStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(next));
    }
  } catch {
    // Session storage is an offline mirror only.
  }
  for (const listener of storageListeners) listener();
}

function subscribeStorage(listener: () => void): () => void {
  storageListeners.add(listener);
  return () => { storageListeners.delete(listener); };
}

function getStorageSnapshot(): StorageState {
  return storageSnapshot;
}

function reloadStorage(): void {
  if (loadingStorage || typeof window === "undefined") return;
  loadingStorage = true;
  void getStorageOverview()
    .then(overview => publishStorage({ overview, error: null }))
    .catch(() => publishStorage({ overview: null, error: "Could not load storage usage." }))
    .finally(() => { loadingStorage = false; });
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export default function StorageSettingsPage() {
  const { t } = useI18n();
  reloadStorage();
  const { overview, error } = useSyncExternalStore(subscribeStorage, getStorageSnapshot, () => EMPTY_STATE);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortMode>("recent");
  const [sortOpen, setSortOpen] = useState(false);
  const [view, setView] = useState<ViewMode>("list");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sortRef = useRef<HTMLDivElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const mounted = useSyncExternalStore(subscribeMounted, () => true, () => false);

  useEffect(() => {
    if (!sortOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!sortRef.current?.contains(event.target as Node)) setSortOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSortOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [sortOpen]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(timer);
  }, [toast]);

  const files = overview?.files ?? [];
  const usedBytes = overview?.usedBytes ?? 0;
  const limitBytes = overview?.limitBytes ?? 512 * 1024 * 1024;
  const percent = Math.min(100, (usedBytes / limitBytes) * 100);
  const nearFull = usedBytes / limitBytes >= 0.9;

  const visibleFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = files.filter(file =>
      `${file.name} ${file.subjectName}`.toLowerCase().includes(q),
    );
    if (sort === "name") {
      return [...filtered].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    }
    if (sort === "size") {
      return [...filtered].sort((a, b) => b.sizeBytes - a.sizeBytes);
    }
    return [...filtered].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [files, query, sort]);

  const selectedVisible = visibleFiles.filter(file => selected.has(file.id)).length;
  const allVisibleSelected = visibleFiles.length > 0 && selectedVisible === visibleFiles.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = selectedVisible > 0 && !allVisibleSelected;
    }
  }, [selectedVisible, allVisibleSelected]);

  const toggleOne = (id: string) => {
    setSelected(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    setSelected(current => {
      const next = new Set(current);
      if (allVisibleSelected) visibleFiles.forEach(file => next.delete(file.id));
      else visibleFiles.forEach(file => next.add(file.id));
      return next;
    });
  };

  const downloadSelected = () => {
    const chosen = files.filter(file => selected.has(file.id));
    chosen.forEach(file => {
      const link = document.createElement("a");
      link.href = `/api/documents/${encodeURIComponent(file.id)}/file`;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
    });
    setToast(`Downloading ${chosen.length} ${chosen.length === 1 ? "file" : "files"}`);
  };

  const confirmDelete = async () => {
    const ids = [...selected];
    if (ids.length === 0) return;
    setBusy(true);
    try {
      const result = await deleteStorageFiles(ids);
      publishStorage({ overview: result, error: null });
      setSelected(new Set());
      setConfirmOpen(false);
      setToast(`${ids.length} ${ids.length === 1 ? "file" : "files"} deleted`);
    } catch {
      publishStorage({ overview: storageSnapshot.overview, error: "Could not delete the selected files." });
      setConfirmOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const renderRow = (file: StorageFile) => (
    <div key={file.id} className={`file-row${selected.has(file.id) ? " selected" : ""}`}>
      <input
        type="checkbox"
        className="file-check"
        aria-label={`Select ${file.name}`}
        checked={selected.has(file.id)}
        onChange={() => toggleOne(file.id)}
      />
      <div className="file-name-wrap">
        <PdfIcon />
        <div style={{ minWidth: 0 }}>
          <div className="file-name" title={file.name}>{file.name}</div>
          <div className="file-sub">{file.subjectName}</div>
        </div>
      </div>
      <span className="modified">{formatDate(file.updatedAt)}</span>
      <span className="size">{formatBytes(file.sizeBytes)}</span>
    </div>
  );

  const renderCard = (file: StorageFile) => (
    <article key={file.id} className={`grid-card${selected.has(file.id) ? " selected" : ""}`}>
      <div className="grid-card-head">
        <PdfIcon />
        <input
          type="checkbox"
          className="file-check"
          aria-label={`Select ${file.name}`}
          checked={selected.has(file.id)}
          onChange={() => toggleOne(file.id)}
        />
      </div>
      <div className="file-name" title={file.name}>{file.name}</div>
      <div className="file-sub">{file.subjectName}</div>
      <div className="modified">{formatDate(file.updatedAt)} · {formatBytes(file.sizeBytes)}</div>
    </article>
  );

  return (
    <div className="storage-page">
      <h1 className="settings-page-title">{t("Storage")}</h1>

      {error ? <p role="alert" className="storage__hint">{error}</p> : null}

      <section className="storage-usage" aria-label="Storage usage">
        <div className="storage-usage__line">
          <strong>{formatBytes(usedBytes)} of {Math.round(limitBytes / (1024 * 1024))} MB used</strong>
          <span>{percent.toFixed(1).replace(/\.0$/, "")}%</span>
        </div>
        <div
          className="storage__bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
          aria-label="Storage used"
        >
          <span className="storage__bar-fill" style={{ width: `${percent}%` }} />
        </div>
        <p className="storage__hint">
          {nearFull
            ? "Storage is almost full. Delete files you no longer need."
            : "Your uploaded PDFs are counted toward storage."}
        </p>
      </section>

      <h2 className="setting-section-title">{t("Manage storage")}</h2>
      <p className="setting-section-description">{t("Manage your storage to free up space")}</p>

      <button
        type="button"
        className="storage-files-summary"
        aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}
      >
        <span>
          <span className="storage-files-summary__title">{t("Files")}</span>
          <span className="storage-files-summary__meta">
            {formatBytes(usedBytes)} · {files.length} {files.length === 1 ? "file" : "files"}
          </span>
        </span>
        <ChevronRight size={22} strokeWidth={1.7} className="storage-chevron" aria-hidden="true" />
      </button>

      {expanded ? (
        <section className="file-manager">
          <div className="manager-top">
            <div className="manager-title-row">
              <h2>{t("Files")}</h2>
              <div className="tools">
                <div className="sort-wrap" ref={sortRef}>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Sort files"
                    aria-haspopup="true"
                    aria-expanded={sortOpen}
                    onClick={() => setSortOpen(value => !value)}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 6h16M7 12h10M10 18h4" />
                    </svg>
                  </button>
                  {sortOpen ? (
                    <div className={`sort-menu${sortOpen ? " open" : ""}`} role="menu">
                      {SORT_OPTIONS.map(option => (
                        <button
                          key={option.mode}
                          type="button"
                          role="menuitemradio"
                          aria-checked={sort === option.mode}
                          className={`sort-option${sort === option.mode ? " active" : ""}`}
                          onClick={() => { setSort(option.mode); setSortOpen(false); }}
                        >
                          {option.label}
                          <Check size={15} className="sort-check" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="view-toggle" role="group" aria-label="File view">
                  <button
                    type="button"
                    className={`icon-button${view === "grid" ? " active" : ""}`}
                    aria-label="Grid view"
                    onClick={() => setView("grid")}
                  >
                    <Grid2X2 size={19} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`icon-button${view === "list" ? " active" : ""}`}
                    aria-label="List view"
                    onClick={() => setView("list")}
                  >
                    <List size={19} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                </div>

                <label className="search-wrap">
                  <Search aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                    placeholder={t("Search files")}
                    aria-label={t("Search files")}
                  />
                </label>
              </div>
            </div>
          </div>

          {mounted && selected.size > 0 && !confirmOpen ? createPortal(
            <div className="selection-bar-layer">
              <div className="selection-bar">
                <span className="selected-count">{selected.size} selected</span>
                <div className="selection-actions">
                  <button type="button" className="action" onClick={downloadSelected}>
                    <Download aria-hidden="true" />
                    {t("Download")}
                  </button>
                  <button type="button" className="action delete" onClick={() => setConfirmOpen(true)}>
                    <Trash2 aria-hidden="true" />
                    {t("Delete")}
                  </button>
                  <button type="button" className="clear-selection" aria-label="Clear selection" onClick={() => setSelected(new Set())}>
                    ×
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          ) : null}

          {visibleFiles.length === 0 ? (
            <div className="storage-empty">
              <strong>No files found</strong>
              Try a different search.
            </div>
          ) : view === "list" ? (
            <>
              <div className="table-head">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  className="file-check"
                  aria-label={t("Select all visible files")}
                  checked={allVisibleSelected}
                  onChange={toggleAll}
                />
                <span>{t("Name")}</span>
                <span className="modified">{t("Modified")}</span>
                <span className="size" style={{ textAlign: "right" }}>{t("Size")}</span>
              </div>
              <div className="file-list">{visibleFiles.map(renderRow)}</div>
            </>
          ) : (
            <div className="grid-view">{visibleFiles.map(renderCard)}</div>
          )}
        </section>
      ) : null}

      {confirmOpen ? (
        <div className="confirm-backdrop" onClick={() => setConfirmOpen(false)}>
          <div
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="storage-delete-title"
            onClick={event => event.stopPropagation()}
          >
            <h3 id="storage-delete-title">Delete selected files?</h3>
            <p>This will permanently remove {selected.size} {selected.size === 1 ? "file" : "files"}.</p>
            <div className="confirm-actions">
              <button type="button" onClick={() => setConfirmOpen(false)}>{t("Cancel")}</button>
              <button type="button" className="confirm" disabled={busy} onClick={() => { void confirmDelete(); }}>
                {t("Delete")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? <div className="storage-toast" role="status">{toast}</div> : null}
    </div>
  );
}
