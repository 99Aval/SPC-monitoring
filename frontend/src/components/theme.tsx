"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

export type Theme = "dark" | "light";

export interface Palette {
  bg: string;
  surface: string;
  surface2: string;
  line: string;
  lineStrong: string;
  ink: string;
  ink2: string;
  muted: string;
  series: string;
  series2: string;
  limit: string;
  center: string;
  band: string;
  ooc: string;
  warn: string;
  ok: string;
}

const VARS: Record<keyof Palette, string> = {
  bg: "--bg",
  surface: "--surface",
  surface2: "--surface-2",
  line: "--line",
  lineStrong: "--line-strong",
  ink: "--ink",
  ink2: "--ink-2",
  muted: "--muted",
  series: "--series",
  series2: "--series-2",
  limit: "--limit",
  center: "--center",
  band: "--band",
  ooc: "--ooc",
  warn: "--warn",
  ok: "--ok",
};

function readPalette(): Palette {
  const style = getComputedStyle(document.documentElement);
  const out = {} as Palette;
  (Object.keys(VARS) as (keyof Palette)[]).forEach((key) => {
    out[key] = style.getPropertyValue(VARS[key]).trim();
  });
  return out;
}

interface ThemeState {
  theme: Theme;
  palette: Palette | null;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeState>({ theme: "dark", palette: null, toggle: () => {} });

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>("dark");
  const [palette, setPalette] = useState<Palette | null>(null);

  useEffect(() => {
    const current: Theme = document.documentElement.classList.contains("dark") ? "dark" : "light";
    setTheme(current);
    setPalette(readPalette());
  }, []);

  const toggle = useCallback(() => {
    const next: Theme = document.documentElement.classList.contains("dark") ? "light" : "dark";
    document.documentElement.classList.toggle("dark", next === "dark");
    try {
      localStorage.setItem("spc-theme", next);
    } catch {
      /* storage unavailable */
    }
    setTheme(next);
    setPalette(readPalette());
  }, []);

  return <ThemeContext.Provider value={{ theme, palette, toggle }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
