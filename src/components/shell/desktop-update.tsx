"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpCircle, Sparkles, X } from "lucide-react";
import { parseChangelog, releaseHighlights } from "@/domain/changelog";
import { ChangelogNoteText } from "../changelog/note-text";
import Modal from "../modal.js";
import { ui } from "@/lib/ui-text.js";
import "./desktop-update.css";

export type DesktopUpdate = { currentVersion: string; version: string; platform: "win32" | "darwin" | "linux"; command: string };
export type UpdateCheckState = "idle" | "checking" | "up-to-date" | "error";
type UpdateCheckResult = { status: "available" | "up-to-date" | "error"; update: DesktopUpdate | null };
export type UpdateHighlights = { items: string[]; totalCount: number; hasMore: boolean };

const EMPTY_HIGHLIGHTS: UpdateHighlights = { items: [], totalCount: 0, hasMore: false };

declare global {
  interface Window {
    pofisUpdates?: {
      get: () => Promise<DesktopUpdate | null>;
      copyCommand: () => Promise<void>;
      check?: () => Promise<UpdateCheckResult>;
      open?: () => Promise<boolean>;
      subscribe: (callback: (update: DesktopUpdate) => void) => () => void;
      onOpen?: (callback: () => void) => () => void;
    };
  }
}

export function useDesktopUpdate(onOpenRequested?: () => void) {
  const [update, setUpdate] = useState<DesktopUpdate | null>(null);
  const [canCheck, setCanCheck] = useState(false);
  const [checkState, setCheckState] = useState<UpdateCheckState>("idle");
  const resetTimer = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const onOpenRef = useRef(onOpenRequested);
  onOpenRef.current = onOpenRequested;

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
    const unsubscribeOpen = bridge.onOpen?.(() => {
      if (mountedRef.current) onOpenRef.current?.();
    });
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
      unsubscribeOpen?.();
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

export function useUpdateHighlights(version: string | null): UpdateHighlights {
  const [highlights, setHighlights] = useState<UpdateHighlights>(EMPTY_HIGHLIGHTS);

  useEffect(() => {
    if (!version) {
      setHighlights(EMPTY_HIGHLIGHTS);
      return;
    }
    const controller = new AbortController();
    fetch("/api/changelog", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) return EMPTY_HIGHLIGHTS;
        const releases = parseChangelog((await response.json()).releases);
        return releaseHighlights(releases, version, 3);
      })
      .then(next => {
        if (!controller.signal.aborted) setHighlights(next);
      })
      .catch(() => {
        if (!controller.signal.aborted) setHighlights(EMPTY_HIGHLIGHTS);
      });
    return () => controller.abort();
  }, [version]);

  return highlights;
}

export function DesktopUpdateBanner({
  update,
  teaser,
  onOpenUpdate,
  onOpenChangelog,
  onDismiss,
}: {
  update: DesktopUpdate;
  teaser?: string;
  onOpenUpdate: () => void;
  onOpenChangelog: (version: string) => void;
  onDismiss: () => void;
}) {
  const text = ui.desktopUpdate;
  return (
    <div className="desktop-update-banner" role="status">
      <div className="desktop-update-banner-copy">
        <ArrowUpCircle size={16} aria-hidden="true" />
        <strong>{text.bannerTitle(update.version)}</strong>
        {teaser && <span className="desktop-update-banner-teaser">{teaser}</span>}
      </div>
      <div className="desktop-update-banner-actions">
        <button type="button" className="text-button desktop-update-banner-link"
          onClick={() => onOpenChangelog(update.version)}>{text.whatsNew}</button>
        <button type="button" className="desktop-update-banner-cta" onClick={onOpenUpdate}>{text.updateAction}</button>
        <button type="button" className="desktop-update-banner-dismiss" onClick={onDismiss}
          aria-label={text.dismiss} title={text.dismiss}>
          <X size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function WhatsNewBanner({
  version,
  onOpenChangelog,
  onDismiss,
}: {
  version: string;
  onOpenChangelog: (version: string) => void;
  onDismiss: () => void;
}) {
  const text = ui.desktopUpdate;
  return (
    <div className="whats-new-banner" role="status">
      <div className="desktop-update-banner-copy">
        <Sparkles size={15} aria-hidden="true" />
        <span>{text.upgradedNotice(version)}</span>
      </div>
      <div className="desktop-update-banner-actions">
        <button type="button" className="text-button desktop-update-banner-link"
          onClick={() => onOpenChangelog(version)}>{text.whatsNewAction}</button>
        <button type="button" className="desktop-update-banner-dismiss" onClick={onDismiss}
          aria-label={text.dismiss} title={text.dismiss}>
          <X size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function DesktopUpdateModal({ update, highlights, onClose, onOpenChangelog, onCopyCommand }: {
  update: DesktopUpdate;
  highlights?: readonly string[];
  onClose: () => void;
  onOpenChangelog: (version: string) => void;
  onCopyCommand?: () => Promise<void>;
}) {
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "error">("idle");
  const fetched = useUpdateHighlights(highlights === undefined ? update.version : null);
  const items = highlights ?? fetched.items;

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
      {items.length > 0 && (
        <ul className="desktop-update-highlights">
          {items.map(item => <li key={item}><ChangelogNoteText text={item} /></li>)}
        </ul>
      )}
      <p>{text.instruction(update.platform === "win32" ? ui.desktop.powershell : ui.desktop.terminal)}</p>
      <code className="desktop-update-command">{update.command}</code>
      <p>{text.confirmation}</p>
      <button type="button" className="text-button desktop-update-history"
        onClick={() => onOpenChangelog(update.version)}>
        {items.length > 0 ? text.allChanges : text.changes}
      </button>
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
