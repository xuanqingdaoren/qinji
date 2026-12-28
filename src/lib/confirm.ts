import { inTauri } from "./api";

/**
 * 统一确认弹窗：Android WebView 可能不支持 window.confirm，
 * 在 Tauri 环境中优先使用原生对话框插件。
 */
export async function confirmDialog(message: string, title = "秦迹"): Promise<boolean> {
  if (inTauri) {
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(message, { title, kind: "warning" });
    } catch {
      // 插件不可用时退回浏览器确认框
    }
  }
  return window.confirm(message);
}
