import { invoke } from "@tauri-apps/api/core";

export const isTauri = "__TAURI_INTERNALS__" in globalThis;
export const isMac = typeof navigator !== "undefined" && /mac/i.test(navigator.platform || navigator.userAgent);

/** "⌘0" on a Mac, "Ctrl+0" elsewhere. */
export const chord = (key: string, shift = false) => (isMac ? `${shift ? "⇧" : ""}⌘${key}` : `Ctrl+${shift ? "Shift+" : ""}${key}`);

/** The platform's command modifier: Cmd on macOS, Ctrl on Windows. */
export const hasCommand = (e: { metaKey: boolean; ctrlKey: boolean }) => (isMac ? e.metaKey : e.ctrlKey);

const IMAGES = ["tif", "tiff", "png", "jpg", "jpeg", "bmp", "czi", "lif"];

/** In a browser there is no native file dialog that returns a path, so the app asks for one instead. */
let askPath: ((title: string, suggestion: string) => Promise<string | null>) | null = null;
export const setPathPrompt = (fn: typeof askPath) => {
  askPath = fn;
};

export async function pickImage(): Promise<string | null> {
  if (!isTauri) return (await askPath?.("Path of the image on this computer", "")) ?? null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  return open({ multiple: false, directory: false, filters: [{ name: "Microscopy and gel images", extensions: IMAGES }] });
}

export async function pickFolder(): Promise<string | null> {
  if (!isTauri) return (await askPath?.("Path of the folder on this computer", "")) ?? null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  return open({ multiple: false, directory: true });
}

export async function pickProtocol(): Promise<string | null> {
  if (!isTauri) return (await askPath?.("Path of the protocol file (.json)", "")) ?? null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  return open({ multiple: false, directory: false, filters: [{ name: "Analysis protocol", extensions: ["json"] }] });
}

export async function pickSavePath(name: string, extension: string): Promise<string | null> {
  if (!isTauri) return (await askPath?.("Save to this path on this computer", name)) ?? null;
  const { save } = await import("@tauri-apps/plugin-dialog");
  return save({ defaultPath: name, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
}

export async function revealFile(path: string): Promise<void> {
  if (isTauri) await invoke("reveal_path", { path });
}

/** Opens the license texts of the software inside the app. The browser version is not distributed, so it has none. */
export const openNotices = () => invoke<void>("open_notices");

/** Files dropped on the window. Only the native shell knows their paths. */
export async function onFilesDropped(handler: (paths: string[]) => void, hover: (over: boolean) => void): Promise<() => void> {
  if (!isTauri) return () => {};
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  return getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (payload.type === "drop") handler(payload.paths);
    hover(payload.type === "enter" || payload.type === "over");
  });
}
