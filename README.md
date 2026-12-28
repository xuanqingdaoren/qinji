# 秦迹

> 山海线 Outrline 复刻：一款离线可用的户外轨迹记录 Android App，基于 Tauri 2 + React 19 + Rust 构建。

[![Release](https://img.shields.io/github/v/release/xuanqingdaoren/qinji?color=2E6B4F)](https://github.com/xuanqingdaoren/qinji/releases)
![Platform](https://img.shields.io/badge/platform-Android%20arm64-2E6B4F)
![Tauri](https://img.shields.io/badge/Tauri-2.x-24C8DB)

## 下载

最新安装包见 [GitHub Releases](https://github.com/xuanqingdaoren/qinji/releases)：

- `qinji-v0.1.0-arm64.apk`（Android 8.0+，arm64-v8a）

<p align="center">
  <img src="docs/images/settings.png" width="260" alt="设置页" />
  <img src="docs/images/detail.png" width="260" alt="轨迹详情" />
</p>

## 主要功能

### 轨迹记录

- 支持步行、骑行、摩托、驾车四种运动类型，按运动类型自动调整 GPS 采样频率：步行 10 秒、骑行 5 秒、摩托/驾车 2 秒。
- 记录过程中实时显示轨迹、时长、里程、配速，并记录海拔与配速曲线。
- 结束按钮采用「长按 2 秒」防误触，带进度动画。
- Android 前台服务 + 锁屏保活，息屏后继续定位记录。
- 支持导入两步路等工具导出的 GPX 轨迹。

### 地图与图层

- 街景、夜间、真实地形、游戏四种在线底图，以及秦 / 汉 / 唐 / 明历史地图图层。
- 历史图层只保留山川、流域与当时行政区划，不显示现代道路和城市细节；当视图中心超出所选朝代疆域时提示「无素材」并回退默认图层。
- 所有地图服务均为免费、无需 API Key 的公开数据源：OpenFreeMap、Esri World Imagery、OpenStreetMap.de、阿里云 DataV 行政区划、OSRM。

### 离线地图

- 在「设置 → 离线地图」中按省 / 市 / 区县行政区划选择区域下载 OSM 瓦片，自动估算瓦片数量与占用空间。
- 离线瓦片保存在 IndexedDB，通过自定义 `qinji-offline://` 协议加载，支持下载进度、取消与清除缓存。
- 记录轨迹时如果断网且已下载离线瓦片，会自动切换到离线图层；网络恢复后自动切回；未下载离线地图时保持原有方式。

### 贴路匹配

- 记录过程中对轨迹点做增量地图匹配，结束后补齐整条轨迹，让保存的路线贴合 OSM 街道数据，避免轨迹横穿建筑。
- 使用 OSRM Match API（步行 / 骑行 / 骑行摩托 / 驾车 profile），匹配失败或超时时自动回退原始 GPS 点，不阻塞保存。
- 贴路几何保存在本地 SQLite 的 `route_geometry` 字段，详情页优先绘制贴路后的路线。

### 分享与标注

- 支持导入图片读取 EXIF 拍摄时间生成标注点，并在详情页编辑照片与备注。
- 分享海报支持经典纯色、毛玻璃、车牌三种路牌样式；自由贴纸为透明背景，透明度 20%–100% 可调。
- 自定义照片分享保留原始尺寸、原始比例与原始格式，不做压缩缩放。
- 支持导出 GPX 轨迹。

### 设置

- 四套软件配色：纸墨、苍山、赤陶、夜岚。
- 中 / 英文语言切换。
- 个人头像上传裁剪、移除与昵称设置。
- 离线地图管理与缓存清理。

## 技术栈

- **前端**：React 19、TypeScript、Vite 7、MapLibre GL 6
- **原生容器**：Tauri 2（Rust）
- **数据存储**：SQLite（rusqlite），图片 / 偏好使用本地存储
- **Android 原生**：Kotlin 前台服务（`LocationManager` / `FusedLocation` 定位封装）、Tauri Plugin 桥接
- **地图匹配**：OSRM Match API
- **行政区划**：阿里云 DataV GeoAtlas
- **离线瓦片**：OpenStreetMap.de

## 本地开发

### 环境要求

- Node.js 20+
- Rust 1.77+
- JDK 17/18、Android SDK、NDK（构建 Android 时）

### 前端开发

```bash
npm install
npm run dev
```

### 构建 Android APK

```bash
npm run build
npx tauri android init        # 首次生成 Android 工程
npx tauri android build --target aarch64 --apk
```

构建产物位于 `src-tauri/gen/android/app/build/outputs/apk/universal/release/`，使用自己的签名密钥签名后安装即可。

> 仓库不包含签名密钥库、已签名 APK 与本机编译缓存，请使用自己的 keystore 进行签名发布。

## 目录结构

```
src/
  components/     地图、图层选择、分享面板、图表等组件
  hooks/          轨迹记录与地图匹配逻辑
  lib/            偏好设置、离线地图、行政区划、地图样式、OSRM 匹配、GPX 等
  screens/        记录 / 收藏 / 统计 / 设置 / 详情页面
src-tauri/
  src/            Rust 后端：SQLite、GPX 解析、轨迹与设置命令
  gen/android/    Android 原生工程与前台定位服务 Kotlin 源码
```

## 说明与限制

- 离线底图使用 OpenStreetMap 公开瓦片，部分偏远地区（如新疆生产建设兵团团场周边）OSM 数据较稀疏，地图会显示为大片空地，属于原始数据覆盖范围问题。
- 历史朝代疆域为按最大控制区概化的示意范围，并非精确历史边界。
- 语言切换目前覆盖主导航与记录、收藏、统计、设置页面，详情页与分享面板的部分文案仍为中文。
- 本项目为个人学习与户外记录用途的复刻实现，与「山海线 Outrline」官方无关。

## License

MIT
