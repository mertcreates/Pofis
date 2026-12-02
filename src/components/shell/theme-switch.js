"use client";
import { Moon, Sun } from "lucide-react";
import { ui } from "@/lib/ui-text.js";

export default function ThemeSwitch({ theme, ready, onToggle }) {
  const dark = theme === "dark";
  const CurrentIcon = dark ? Moon : Sun;
  const action = dark ? ui.theme.switchToLight : ui.theme.switchToDark;
  return (
    <button
      className="theme-switch"
      type="button"
      aria-label={action}
      title={action}
      onClick={onToggle}
      disabled={!ready}
    >
      <CurrentIcon size={17} strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}
