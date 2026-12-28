import { useEffect, useMemo, useRef, useState } from "react";
import { IconCheck } from "../components/Icons";
import {
  THEME_OPTIONS,
  makeAvatarDataUrl,
  updatePrefs,
  usePrefs,
  useT,
  type Language,
} from "../lib/prefs";
import {
  clearOfflineTiles,
  downloadTileList,
  formatOfflineBytes,
  loadOfflineRegions,
  offlineStats,
  planRegionTiles,
  saveOfflineRegion,
  type OfflineProgress,
  type OfflineRegionRecord,
  type OfflineStats,
  type RegionLevel,
} from "../lib/offline";
import { loadRegions, type RegionFeature } from "../lib/regions";
import { confirmDialog } from "../lib/confirm";

function levelLabel(level: RegionLevel, t: (zh: string, en: string) => string): string {
  if (level === "province") return t("省", "Province");
  if (level === "city") return t("市", "City");
  return t("区县", "District");
}

export default function SettingsScreen() {
  const prefs = usePrefs();
  const t = useT();
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  const [provinces, setProvinces] = useState<RegionFeature[]>([]);
  const [cities, setCities] = useState<RegionFeature[]>([]);
  const [districts, setDistricts] = useState<RegionFeature[]>([]);
  const [provinceCode, setProvinceCode] = useState("");
  const [cityCode, setCityCode] = useState("");
  const [districtCode, setDistrictCode] = useState("");
  const [regionsLoading, setRegionsLoading] = useState(false);
  const [childrenLoading, setChildrenLoading] = useState(false);
  const [regionError, setRegionError] = useState<string | null>(null);

  const [stats, setStats] = useState<OfflineStats>({ count: 0, bytes: 0 });
  const [downloadedRegions, setDownloadedRegions] = useState<OfflineRegionRecord[]>(() =>
    loadOfflineRegions(),
  );
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<OfflineProgress | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const refreshStats = async () => {
    setStats(await offlineStats());
    setDownloadedRegions(loadOfflineRegions());
  };

  useEffect(() => {
    void refreshStats();
    let cancelled = false;
    setRegionsLoading(true);
    setRegionError(null);
    loadRegions(100000)
      .then((items) => {
        if (cancelled) return;
        setProvinces(items);
        if (items.length === 0) {
          setRegionError(t("行政区划数据加载失败，请检查网络后重试。", "Failed to load region data. Check your network and try again."));
        }
      })
      .finally(() => {
        if (!cancelled) setRegionsLoading(false);
      });
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setCities([]);
    setDistricts([]);
    setCityCode("");
    setDistrictCode("");
    if (!provinceCode) return;
    let cancelled = false;
    setChildrenLoading(true);
    setRegionError(null);
    loadRegions(provinceCode)
      .then((items) => {
        if (cancelled) return;
        // 直辖市下一级直接是区县
        if (items.length > 0 && items.every((item) => item.level === "district")) {
          setCities([]);
          setDistricts(items);
        } else {
          setCities(items);
          setDistricts([]);
        }
      })
      .finally(() => {
        if (!cancelled) setChildrenLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [provinceCode]);

  useEffect(() => {
    setDistricts((current) => (cities.length === 0 ? current : []));
    setDistrictCode("");
    if (!cityCode) return;
    let cancelled = false;
    setChildrenLoading(true);
    loadRegions(cityCode)
      .then((items) => {
        if (cancelled) return;
        setDistricts(items);
      })
      .finally(() => {
        if (!cancelled) setChildrenLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cityCode, cities.length]);

  const province = useMemo(
    () => provinces.find((item) => item.adcode === provinceCode) ?? null,
    [provinces, provinceCode],
  );
  const city = useMemo(
    () => cities.find((item) => item.adcode === cityCode) ?? null,
    [cities, cityCode],
  );
  const district = useMemo(
    () => districts.find((item) => item.adcode === districtCode) ?? null,
    [districts, districtCode],
  );
  const chosen = district ?? city ?? province;
  const municipality = Boolean(province && cities.length === 0 && districts.length > 0);
  const chosenLevel: RegionLevel | null = chosen
    ? (district?.level ?? city?.level ?? (municipality ? "city" : "province"))
    : null;

  const plan = useMemo(() => {
    if (!chosen || !chosenLevel) return null;
    return planRegionTiles(chosen.bbox, chosenLevel);
  }, [chosen, chosenLevel]);

  const handleAvatar = async (file: File) => {
    try {
      setAvatarError(null);
      const dataUrl = await makeAvatarDataUrl(file);
      updatePrefs({ avatar: dataUrl });
    } catch (error) {
      setAvatarError(error instanceof Error ? error.message : t("头像处理失败", "Avatar failed"));
    }
  };

  const handleDownload = async () => {
    if (!chosen || !chosenLevel || !plan || downloading) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setDownloading(true);
    setMessage(null);
    setProgress({ done: 0, total: plan.count, bytes: 0, saved: 0, failed: 0 });
    try {
      const result = await downloadTileList(plan.tiles, {
        signal: controller.signal,
        onProgress: (value) => setProgress(value),
      });
      await refreshStats();
      if (controller.signal.aborted) {
        setMessage(t("已取消下载，已下载的瓦片仍会保留。", "Download cancelled; saved tiles are kept."));
      } else {
        if (result.saved > 0) {
          saveOfflineRegion({
            adcode: chosen.adcode,
            name: chosen.name,
            level: chosenLevel,
            minZoom: plan.minZoom,
            maxZoom: plan.maxZoom,
            tileCount: result.saved,
            downloadedAt: Date.now(),
          });
          setDownloadedRegions(loadOfflineRegions());
          window.dispatchEvent(new Event("qinji-offline-changed"));
        }
        const failedText =
          result.failed > 0
            ? t(`，${result.failed} 张失败`, `, ${result.failed} failed`)
            : "";
        setMessage(
          t(
            `已下载「${chosen.name}」${result.saved} 张瓦片（${formatOfflineBytes(result.bytes)}）${failedText}。`,
            `Downloaded ${result.saved} tiles for ${chosen.name} (${formatOfflineBytes(result.bytes)})${failedText}.`,
          ),
        );
      }
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : t("离线地图下载失败", "Offline download failed"),
      );
    } finally {
      setDownloading(false);
      setProgress(null);
      abortRef.current = null;
    }
  };

  const handleClear = async () => {
    if (downloading) return;
    if (
      !(await confirmDialog(
        t("清除全部离线地图？已下载的行政区瓦片都会被删除。", "Clear all offline maps? All downloaded tiles will be removed."),
      ))
    ) {
      return;
    }
    await clearOfflineTiles();
    await refreshStats();
    setMessage(t("已清除全部离线地图缓存。", "All offline map cache cleared."));
    window.dispatchEvent(new Event("qinji-offline-changed"));
  };

  const progressPercent =
    progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="screen-inner settings-screen">
      <header className="settings-head">
        <p className="eyebrow">{t("设置", "SETTINGS")}</p>
        <h1 className="page-title">{t("把秦迹调成你喜欢的样子。", "Make Qinji yours.")}</h1>
      </header>

      <section className="settings-card profile-card">
        <div className="profile-row">
          <button
            type="button"
            className="avatar-btn"
            onClick={() => avatarInputRef.current?.click()}
            aria-label={t("选择头像", "Choose avatar")}
          >
            {prefs.avatar ? (
              <img src={prefs.avatar} alt="" />
            ) : (
              <span>{(prefs.nickname.trim()[0] ?? t("迹", "Q")).toUpperCase()}</span>
            )}
          </button>
          <div className="profile-fields">
            <label className="settings-label" htmlFor="settings-nickname">
              {t("个人昵称", "Nickname")}
            </label>
            <input
              id="settings-nickname"
              className="settings-input"
              value={prefs.nickname}
              maxLength={24}
              placeholder={t("给自己起个名字", "What should we call you?")}
              onChange={(event) => updatePrefs({ nickname: event.target.value })}
            />
            <div className="profile-avatar-actions">
              <button
                type="button"
                className="text-btn profile-avatar-link"
                onClick={() => avatarInputRef.current?.click()}
              >
                {t("更换头像", "Change avatar")}
              </button>
              {prefs.avatar && (
                <button
                  type="button"
                  className="text-btn profile-avatar-link"
                  onClick={() => updatePrefs({ avatar: "" })}
                >
                  {t("移除头像", "Remove")}
                </button>
              )}
            </div>
          </div>
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/*"
            className="hidden-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleAvatar(file);
              event.target.value = "";
            }}
          />
        </div>
        {avatarError && <p className="settings-error">{avatarError}</p>}
      </section>

      <section className="settings-card">
        <div className="settings-section-head">
          <h2>{t("软件配色", "Theme")}</h2>
          <span>{t("随时换一种心情", "Switch the mood anytime")}</span>
        </div>
        <div className="theme-grid">
          {THEME_OPTIONS.map((option) => {
            const active = prefs.theme === option.id;
            return (
              <button
                type="button"
                key={option.id}
                className={`theme-card ${active ? "active" : ""}`}
                onClick={() => updatePrefs({ theme: option.id })}
              >
                <span className="theme-dots">
                  {option.colors.map((color) => (
                    <i key={color} style={{ background: color }} />
                  ))}
                </span>
                <strong>{t(option.label, option.labelEn)}</strong>
                {active && (
                  <span className="theme-check">
                    <IconCheck size={13} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      <section className="settings-card">
        <div className="settings-section-head">
          <h2>{t("语言", "Language")}</h2>
          <span>{t("切换界面显示语言", "Interface language")}</span>
        </div>
        <div className="language-row">
          {(
            [
              ["zh", "简体中文"],
              ["en", "English"],
            ] as Array<[Language, string]>
          ).map(([value, label]) => (
            <button
              type="button"
              key={value}
              className={`language-btn ${prefs.language === value ? "active" : ""}`}
              onClick={() => updatePrefs({ language: value })}
            >
              {label}
              {prefs.language === value && <IconCheck size={14} />}
            </button>
          ))}
        </div>
      </section>

      <section className="settings-card offline-card">
        <div className="settings-section-head">
          <h2>{t("离线地图", "Offline maps")}</h2>
          <span>{t("按行政区下载，断网也能看地图", "Download by region, view maps offline")}</span>
        </div>

        <div className="offline-summary">
          <span>
            {t(
              `已缓存 ${stats.count} 张瓦片 · ${formatOfflineBytes(stats.bytes)}`,
              `${stats.count} tiles cached · ${formatOfflineBytes(stats.bytes)}`,
            )}
          </span>
          <span className="offline-source">© OpenStreetMap contributors</span>
        </div>

        {downloadedRegions.length > 0 && (
          <div className="offline-region-tags">
            {downloadedRegions.map((item) => (
              <span key={item.adcode} className="offline-region-tag">
                {item.name} · z{item.minZoom}–{item.maxZoom}
              </span>
            ))}
          </div>
        )}

        <div className="region-selects">
          <label>
            <span>{t("省份", "Province")}</span>
            <select
              className="settings-select"
              value={provinceCode}
              disabled={regionsLoading || downloading}
              onChange={(event) => setProvinceCode(event.target.value)}
            >
              <option value="">
                {regionsLoading ? t("正在加载…", "Loading…") : t("全省", "All province")}
              </option>
              {provinces.map((item) => (
                <option key={item.adcode} value={item.adcode}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>

          {provinceCode && cities.length > 0 && (
            <label>
              <span>{t("城市", "City")}</span>
              <select
                className="settings-select"
                value={cityCode}
                disabled={downloading || childrenLoading}
                onChange={(event) => setCityCode(event.target.value)}
              >
                <option value="">{t("全市", "All cities")}</option>
                {cities.map((item) => (
                  <option key={item.adcode} value={item.adcode}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {provinceCode && districts.length > 0 && (
            <label>
              <span>{t("区县", "District")}</span>
              <select
                className="settings-select"
                value={districtCode}
                disabled={downloading || childrenLoading}
                onChange={(event) => setDistrictCode(event.target.value)}
              >
                <option value="">{t("全部区县", "All districts")}</option>
                {districts.map((item) => (
                  <option key={item.adcode} value={item.adcode}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {childrenLoading && (
          <p className="offline-message">{t("正在加载行政区划…", "Loading regions…")}</p>
        )}

        {chosen && plan && chosenLevel && (
          <div className="offline-plan">
            <strong>
              {chosen.name} · {levelLabel(chosenLevel, t)}
            </strong>
            <span>
              {t(
                `缩放级别 z${plan.minZoom}–z${plan.maxZoom} · 约 ${plan.count} 张 · ${formatOfflineBytes(plan.bytes)}`,
                `Zoom z${plan.minZoom}–z${plan.maxZoom} · about ${plan.count} tiles · ${formatOfflineBytes(plan.bytes)}`,
              )}
            </span>
          </div>
        )}

        {progress && (
          <div className="offline-progress">
            <div className="offline-progress-bar">
              <span style={{ width: `${progressPercent}%` }} />
            </div>
            <span className="offline-progress-text">
              {t(
                `正在下载 ${progress.done}/${progress.total} · ${formatOfflineBytes(progress.bytes)}`,
                `Downloading ${progress.done}/${progress.total} · ${formatOfflineBytes(progress.bytes)}`,
              )}
            </span>
          </div>
        )}

        {regionError && <p className="offline-message">{regionError}</p>}
        {message && <p className="offline-message">{message}</p>}

        <div className="offline-actions">
          {downloading ? (
            <button
              type="button"
              className="offline-btn"
              onClick={() => abortRef.current?.abort()}
            >
              {t("取消下载", "Cancel")}
            </button>
          ) : (
            <button
              type="button"
              className="offline-btn primary"
              disabled={!chosen || !plan || downloading || regionsLoading}
              onClick={() => void handleDownload()}
            >
              {chosen ? t(`下载「${chosen.name}」`, `Download ${chosen.name}`) : t("选择行政区", "Choose region")}
            </button>
          )}
          <button
            type="button"
            className="offline-btn"
            disabled={downloading || stats.count === 0}
            onClick={() => void handleClear()}
          >
            {t("清除缓存", "Clear cache")}
          </button>
        </div>

        <p className="settings-footnote">
          {t(
            "离线瓦片来自 OpenStreetMap。省级缩放较粗，适合看大范围；市、区县会自动提高缩放级别，适合街道级记录。",
            "Offline tiles come from OpenStreetMap. Province downloads are coarser; city and district downloads use higher zoom for street-level tracking.",
          )}
        </p>
      </section>
    </div>
  );
}
