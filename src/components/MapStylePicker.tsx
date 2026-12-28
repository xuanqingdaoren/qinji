import { useState } from "react";
import { createPortal } from "react-dom";
import { IconCheck, IconClose, IconLayers } from "./Icons";
import {
  HISTORY_DYNASTIES,
  MAP_STYLE_OPTIONS,
  dynastyLabel,
  setMapStyle,
  styleLabel,
  useHistoryDynasty,
  useMapStyle,
  type HistoryDynasty,
} from "../lib/mapStyles";
import { useT } from "../lib/prefs";

interface MapStylePickerProps {
  onPickHistory?: (dynasty: HistoryDynasty) => void;
}

export default function MapStylePicker({ onPickHistory }: MapStylePickerProps) {
  const current = useMapStyle();
  const dynasty = useHistoryDynasty();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(current === "history");

  const triggerLabel =
    current === "history" ? `${t("历史", "History")} · ${dynastyLabel(dynasty)}` : styleLabel(current);

  return (
    <>
      <button
        type="button"
        className="map-style-trigger"
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
        aria-label={t("切换地图图层", "Switch map layer")}
      >
        <IconLayers size={15} />
        <span>{triggerLabel}</span>
      </button>

      {open &&
        createPortal(
          <div className="style-sheet-backdrop" onClick={() => setOpen(false)}>
            <div
              className="style-sheet"
              onClick={(event) => event.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label={t("地图图层", "Map layers")}
            >
              <div className="sheet-grabber" />
              <header className="style-sheet-head">
                <div>
                  <p className="eyebrow">{t("地图图层", "MAP LAYERS")}</p>
                  <h2>{t("换一种方式看这段路。", "See this route another way.")}</h2>
                </div>
                <button
                  type="button"
                  className="round-btn light"
                  onClick={() => setOpen(false)}
                  aria-label={t("关闭", "Close")}
                >
                  <IconClose size={19} />
                </button>
              </header>

              <div className="style-options">
                {MAP_STYLE_OPTIONS.map((option) => {
                  const active = option.id === current;
                  const isHistory = option.id === "history";
                  return (
                    <div className="style-option-group" key={option.id}>
                      <button
                        type="button"
                        className={`style-option ${active ? "active" : ""}`}
                        onClick={() => {
                          if (isHistory) {
                            setExpanded(true);
                            return;
                          }
                          setMapStyle(option.id);
                          setOpen(false);
                        }}
                      >
                        <span className={`style-swatch swatch-${option.swatch}`} />
                        <span className="style-option-text">
                          <strong>{t(option.label, styleLabelEn(option.id))}</strong>
                          <small>{t(option.desc, styleDescEn(option.id))}</small>
                        </span>
                        {active && (
                          <span className="style-check">
                            <IconCheck size={16} />
                          </span>
                        )}
                      </button>

                      {isHistory && expanded && (
                        <div className="history-dynasties">
                          {HISTORY_DYNASTIES.map((item) => {
                            const picked = current === "history" && dynasty === item.id;
                            return (
                              <button
                                type="button"
                                key={item.id}
                                className={`dynasty-chip ${picked ? "active" : ""}`}
                                onClick={() => {
                                  onPickHistory?.(item.id);
                                  setOpen(false);
                                }}
                              >
                                <strong>{dynastyLabel(item.id)}</strong>
                                <small>{item.years}</small>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <p className="style-footnote">
                {t(
                  "历史图层隐藏现代道路与地名，仅保留山川、流域和当时行政区划；疆域为示意范围。离线地图可在「设置 → 离线地图」按行政区下载，记录轨迹时断网会自动启用。",
                  "Historical layers hide modern roads and place names, keeping only mountains, rivers and period divisions (approximate). Download offline maps by administrative region in Settings → Offline maps; they turn on automatically when recording without network.",
                )}
              </p>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function styleLabelEn(id: string): string {
  switch (id) {
    case "street":
      return "Street";
    case "night":
      return "Night";
    case "terrain":
      return "Terrain";
    case "game":
      return "Game";
    case "history":
      return "History";
    case "offline":
      return "Offline";
    default:
      return id;
  }
}

function styleDescEn(id: string): string {
  switch (id) {
    case "street":
      return "Bright full street map";
    case "night":
      return "Dark basemap for night rides";
    case "terrain":
      return "Satellite imagery and hillshade";
    case "game":
      return "High-contrast game palette";
    case "history":
      return "Dynasty territory, mountains and divisions";
    case "offline":
      return "Auto-enabled offline; download in Settings";
    default:
      return "";
  }
}
