"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { useStore } from "../lib/store/useStore";

type Theme = "light" | "dark";

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>("light");
  const [mounted, setMounted] = useState(false);
  const { checkSession } = useStore();

  useEffect(() => {
    // 1. Session Handshake
    checkSession();

    // 2. Theme Sync
    const savedTheme = localStorage.getItem("theme") as Theme;
    if (savedTheme) {
      setTheme(savedTheme);
      document.documentElement.classList.remove("light", "dark");
      document.documentElement.classList.add(savedTheme);
    } else if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
      setTheme("dark");
      document.documentElement.classList.add("dark");
    }

    // 3. Service Worker Registration & Cache-Busting Update Check
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      const isCapacitor = !!(window as any).Capacitor?.isNativePlatform?.();
      if (isCapacitor) {
        navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
      } else {
        const swPath = window.location.pathname.startsWith('/pdd-project') ? '/pdd-project/sw.js' : '/sw.js';
        navigator.serviceWorker.register(swPath, { updateViaCache: 'none' })
          .then((reg) => reg.update().catch(() => {}))
          .catch((err) => console.warn('SW Handshake Failed:', err));
      }
    }

    setMounted(true);
  }, [checkSession]);

  const toggleTheme = () => {
    const newTheme = theme === "light" ? "dark" : "light";
    setTheme(newTheme);
    localStorage.setItem("theme", newTheme);
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(newTheme);
  };

  // Pre-render a div with the background color to prevent flash
  if (!mounted) return <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A]">{children}</div>;

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
};
