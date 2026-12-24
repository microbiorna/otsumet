import type { LicenseState } from "@workspace/shared-types";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Mode } from "./studio";

export type Theme = "dark" | "light" | "system";
export interface Recent { path: string; name: string; mode: Mode; opened: string }

interface Prefs {
  theme: Theme;
  recents: Recent[];
  panels: Record<string, number> | null;
  license: LicenseState | null;
  setTheme: (theme: Theme) => void;
  addRecent: (r: Omit<Recent, "opened">) => void;
  removeRecent: (path: string) => void;
  setPanels: (layout: Record<string, number>) => void;
  setLicense: (license: LicenseState) => void;
}

export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      theme: "dark",
      recents: [],
      panels: null,
      license: null,
      setTheme: (theme) => {
        set({ theme });
        applyTheme(theme);
      },
      addRecent: (r) => set((s) => ({ recents: [{ ...r, opened: new Date().toISOString() }, ...s.recents.filter((x) => x.path !== r.path)].slice(0, 8) })),
      removeRecent: (path) => set((s) => ({ recents: s.recents.filter((x) => x.path !== path) })),
      setPanels: (panels) => set({ panels }),
      setLicense: (license) => set({ license }),
    }),
    { name: "prefs", partialize: ({ theme, recents, panels }) => ({ theme, recents, panels }) },
  ),
);

export function applyTheme(theme: Theme) {
  const light = theme === "light" || (theme === "system" && matchMedia("(prefers-color-scheme: light)").matches);
  document.documentElement.dataset.theme = light ? "light" : "dark";
}

export const useFeature = (name: string) => usePrefs((s) => s.license === null || s.license.features.includes(name));
