"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Modal from "../modal.js";
import { ui } from "@/lib/ui-text.js";
import "./desktop-update.css";

export type DesktopUpdate = { currentVersion: string; version: string; platform: "win32" | "darwin" | "linux"; command: string };
export type UpdateCheckState = "idle" | "checking" | "up-to-date" | "error";
type UpdateCheckResult = { status: "available" | "up-to-date" | "error"; update: DesktopUpdate | null };

declare global {
  interface Window {
    pofisUpdates?: {
      get: () => Promise<DesktopUpdate | null>;
      copyCommand: () => Promise<void>;
      check?: () => Promise<UpdateCheckResult>;
      subscribe: (callback: (update: DesktopUpdate) => void) => () => void;
    };
  }
}

export function useDesktopUpdate() {
  const [update, setUpdate] = useState<DesktopUpdate | null>(null);
  const [canCheck, setCanCheck] = useState(false);
  const [checkState, setCheckState] = useState<UpdateCheckState>("idle");
  const resetTimer = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const bridge = window.pofisUpdates;
    if (!bridge) {
      return () => {
        mountedRef.current = false;
        if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
      };
    }
    const receive = (next: DesktopUpdate | null) => {
      if (mountedRef.current && next) setUpdate(next);
    };
    const unsubscribe = bridge.subscribe(receive);
    bridge.get()
      .then(next => {
        if (!mountedRef.current) return;
        setCanCheck(typeof bridge.check === "function");
        receive(next);
      })
      .catch(() => console.warn(ui.diagnostics.updateLoadFailed));
    return () => {
      mountedRef.current = false;
      unsubscribe();
      if (resetTimer.current !== null) {
        window.clearTimeout(resetTimer.current);
        resetTimer.current = null;
      }
    };
  }, []);

  const check = useCallback(async (): Promise<boolean> => {
    const bridge = window.pofisUpdates;
    if (!bridge?.check || !mountedRef.current) return false;
    if (resetTimer.current !== null) {
      window.clearTimeout(resetTimer.current);
      resetTimer.current = null;
    }
    setCheckState("checking");
    try {
      const result = await bridge.check();
      if (!mountedRef.current) return false;
      if (result?.status === "available" && result.update) {
        setUpdate(result.update);
        setCheckState("idle");
        return true;
      }
      const nextState: UpdateCheckState = result?.status === "error" ? "error" : "up-to-date";
      setCheckState(nextState);
      resetTimer.current = window.setTimeout(() => {
        resetTimer.current = null;
        if (mountedRef.current) setCheckState("idle");
      }, 4000);
      return false;
    } catch {
      if (!mountedRef.current) return false;
      setCheckState("error");
      resetTimer.current = window.setTimeout(() => {
        resetTimer.current = null;
        if (mountedRef.current) setCheckState("idle");
      }, 4000);
      return false;
    }
  }, []);

  return { update, canCheck, checkState, check };
}

export function DesktopUpdateModal({ update, onClose, onOpenChangelog, onCopyCommand }: {
  update: DesktopUpdate;
  onClose: () => void;
  onOpenChangelog: (version: string) => void;
  onCopyCommand?: () => Promise<void>;
}) {
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "error">("idle");
  async function copy() {
    setStatus("copying");
    try {
      if (onCopyCommand) {
        await onCopyCommand();
      } else {
        if (!window.pofisUpdates) throw new Error(ui.desktop.bridgeMissing);
        await window.pofisUpdates.copyCommand();
      }
      setStatus("copied");
    } catch {
      console.warn(ui.diagnostics.updateCopyFailed);
      setStatus("error");
    }
  }
  const text = ui.desktopUpdate;
  return <Modal title={text.title} onClose={onClose} className="desktop-update-modal"
    description={text.versions(update.currentVersion, update.version)}>
    <div className="desktop-update-content">
      <p>{text.instruction(update.platform === "win32" ? ui.desktop.powershell : ui.desktop.terminal)}</p>
      <code className="desktop-update-command">{update.command}</code>
      <p>{text.confirmation}</p>
      <button type="button" className="text-button desktop-update-history"
        onClick={() => onOpenChangelog(update.version)}>{text.changes}</button>
      <div className="desktop-update-actions">
        <button type="button" className="primary" disabled={status === "copying"} onClick={copy}>
          {status === "copied" ? text.copied : status === "copying" ? text.copying : text.copy}
        </button>
        <button type="button" className="text-button" onClick={onClose}>{text.later}</button>
      </div>
      <p className={status === "error" ? "desktop-update-status" : "visually-hidden"} role="status">
        {status === "copied" ? text.copied : status === "error" ? text.copyError : ""}
      </p>
    </div>
  </Modal>;
}
