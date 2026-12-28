import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import DetailScreen from "./screens/DetailScreen";
import RecordScreen from "./screens/RecordScreen";
import SettingsScreen from "./screens/SettingsScreen";
import ShareSheet from "./components/ShareSheet";
import StatsScreen from "./screens/StatsScreen";
import TracksScreen from "./screens/TracksScreen";
import { IconChart, IconRecord, IconRoute, IconSettings } from "./components/Icons";
import { useT } from "./lib/prefs";
import type { Track, TrackSummary } from "./types";

type TabKey = "record" | "tracks" | "stats" | "settings";

export default function App() {
  const t = useT();
  const [tab, setTab] = useState<TabKey>("record");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [shareTrack, setShareTrack] = useState<Track | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const handleFinished = (summary: TrackSummary) => {
    setRefreshKey((value) => value + 1);
    setDetailId(summary.id);
  };

  const handleChanged = () => setRefreshKey((value) => value + 1);

  const tabs: Array<{ key: TabKey; label: string; icon: (active: boolean) => ReactNode }> = [
    {
      key: "record",
      label: t("记录", "Record"),
      icon: (active) => <IconRecord size={22} className={active ? "tab-active-icon" : ""} />,
    },
    {
      key: "tracks",
      label: t("收藏", "Tracks"),
      icon: (active) => <IconRoute size={22} className={active ? "tab-active-icon" : ""} />,
    },
    {
      key: "stats",
      label: t("统计", "Stats"),
      icon: (active) => <IconChart size={22} className={active ? "tab-active-icon" : ""} />,
    },
    {
      key: "settings",
      label: t("设置", "Settings"),
      icon: (active) => <IconSettings size={22} className={active ? "tab-active-icon" : ""} />,
    },
  ];

  return (
    <div className="app-shell">
      <div className={`screen-layer ${tab === "record" ? "active" : ""}`}>
        <RecordScreen onFinished={handleFinished} onToast={showToast} />
      </div>
      <div className={`screen-layer ${tab === "tracks" ? "active" : ""}`}>
        <TracksScreen refreshKey={refreshKey} onOpen={setDetailId} onToast={showToast} />
      </div>
      <div className={`screen-layer ${tab === "stats" ? "active" : ""}`}>
        <StatsScreen refreshKey={refreshKey} onOpen={setDetailId} onToast={showToast} />
      </div>
      <div className={`screen-layer ${tab === "settings" ? "active" : ""}`}>
        <SettingsScreen />
      </div>

      <nav className="tabbar" aria-label={t("主导航", "Main navigation")}>
        {tabs.map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              className={`tab ${active ? "active" : ""}`}
              onClick={() => setTab(item.key)}
              aria-current={active ? "page" : undefined}
            >
              {item.icon(active)}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {detailId && (
        <DetailScreen
          id={detailId}
          onClose={() => setDetailId(null)}
          onChanged={handleChanged}
          onShare={setShareTrack}
          onToast={showToast}
        />
      )}

      {shareTrack && (
        <ShareSheet
          track={shareTrack}
          onClose={() => setShareTrack(null)}
          onToast={showToast}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
