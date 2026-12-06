"use client";

import { useEffect } from "react";
import { useTheme } from "next-themes";

/**
 * Makes the native window chrome follow the app theme instead of Windows.
 * Mounted in the root layout so setup and login are covered too.
 */
export function ThemeSync() {
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (!resolvedTheme) return;
    window.ipc?.send("set-native-theme", resolvedTheme === "light");
  }, [resolvedTheme]);

  return null;
}
