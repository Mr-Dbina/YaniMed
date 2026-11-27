"use client";

import { useSyncExternalStore } from "react";
import { useSettings } from "@/lib/settings-context";

const subscribe = () => () => {};
const getServerSnapshot = () => false;
const getClientSnapshot = () => true;

export default function SettingsLoading() {
  const mounted = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
  const { ready } = useSettings();

  if (mounted && ready) return null;

  return (
    <p className="settings-loading" role="status">
      Loading settings…
    </p>
  );
}
