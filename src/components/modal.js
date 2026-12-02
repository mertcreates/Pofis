"use client";

import { useEffect, useId, useRef, useState } from "react";
import Icon from "./ui-icon.js";
import { ui } from "@/lib/ui-text.js";

/**
 * Yalnızca gerçekten kapanmış ve unmount edilmeyen dialog close olaylarını ilet.
 * React Strict Mode yeniden kurulumunda ilk temizliğin kuyrukladığı gecikmeli close
 * olayını yok sayar.
 *
 * @param {{ open: boolean, unmounting: boolean }} state
 * @returns {boolean}
 */
export function shouldForwardDialogClose({ open, unmounting }) {
  return !open && !unmounting;
}

/**
 * İşaretçi konumunun dialog içerik kutusu dışında kalıp kalmadığını döndür.
 *
 * @param {{ left: number, right: number, top: number, bottom: number }} rect
 * @param {number} clientX
 * @param {number} clientY
 * @returns {boolean}
 */
export function isOutsideDialogRect(rect, clientX, clientY) {
  return (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom
  );
}

/**
 * @param {{
 *   title: string,
 *   description?: import('react').ReactNode,
 *   headerAction?: import('react').ReactNode,
 *   className?: string,
 *   initialFocus?: 'close' | 'title',
 *   dismissOnBackdrop?: boolean,
 *   onClose: () => void,
 *   onBack?: () => void,
 *   backLabel?: string,
 *   onTitleClick?: () => void,
 *   children: import('react').ReactNode,
 * }} props
 */
export default function Modal({
  onClose,
  title,
  description,
  headerAction,
  onTitleClick,
  onBack,
  backLabel,
  className = "",
  initialFocus = "close",
  dismissOnBackdrop = true,
  children,
}) {
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const titleRef = useRef(null);
  const bodyRef = useRef(null);
  const previousTitle = useRef(title);
  const gesture = useRef(null);
  const dragMoved = useRef(false);
  const backdropPointerDown = useRef(false);
  const unmounting = useRef(false);
  const [dragOffset, setDragOffset] = useState(0);
  const titleId = useId();
  const descriptionId = useId();
  const hasPlainDescription = typeof description === "string" || typeof description === "number";

  useEffect(() => {
    unmounting.current = false;
    const dialog = dialogRef.current;
    previousTitle.current = title;
    const opener = document.activeElement;
    const { scrollX, scrollY } = window;
    const root = document.documentElement;
    const previous = {
      overflow: root.style.overflow,
      scrollbarGutter: root.style.scrollbarGutter,
    };
    // Reserve a classic scrollbar's space while keeping the sidebar's scroll container.
    if (window.innerWidth > root.clientWidth)
      root.style.scrollbarGutter = "stable";
    root.style.overflow = "hidden";
    if (!dialog.open) dialog.showModal();
    (initialFocus === "title" ? titleRef : closeRef).current.focus({ preventScroll: true });
    return () => {
      unmounting.current = true;
      if (dialog.open) dialog.close();
      Object.assign(root.style, previous);
      window.scrollTo(scrollX, scrollY);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (previousTitle.current === title) return;
    previousTitle.current = title;
    bodyRef.current.scrollTop = 0;
    titleRef.current.focus({ preventScroll: true });
  }, [title]);

  return (
    <dialog
      ref={dialogRef}
      className={`app-modal ${className}`}
      closedby={dismissOnBackdrop ? "any" : "closerequest"}
      data-dragging={dragOffset > 0}
      style={
        dragOffset > 0
          ? { transform: `translateY(${dragOffset}px)` }
          : undefined
      }
      aria-labelledby={titleId}
      aria-describedby={description && hasPlainDescription ? descriptionId : undefined}
      onPointerDown={(event) => {
        if ("closedBy" in HTMLDialogElement.prototype) return;
        if (!dismissOnBackdrop || event.target !== dialogRef.current) {
          backdropPointerDown.current = false;
          return;
        }
        backdropPointerDown.current = isOutsideDialogRect(
          event.currentTarget.getBoundingClientRect(),
          event.clientX,
          event.clientY,
        );
      }}
      onClick={(event) => {
        if ("closedBy" in HTMLDialogElement.prototype) return;
        const shouldClose =
          backdropPointerDown.current &&
          dismissOnBackdrop &&
          event.target === dialogRef.current &&
          isOutsideDialogRect(
            event.currentTarget.getBoundingClientRect(),
            event.clientX,
            event.clientY,
          );
        backdropPointerDown.current = false;
        if (shouldClose) onClose();
      }}
      onClose={(event) => {
        if (shouldForwardDialogClose({
          open: event.currentTarget.open,
          unmounting: unmounting.current,
        })) {
          onClose();
        }
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls = [
          ...event.currentTarget.querySelectorAll(
            "button, a[href], input, select, textarea, [tabindex]",
          ),
        ].filter(
          (element) =>
            element.tabIndex >= 0 &&
            !element.matches(":disabled") &&
            element.getClientRects().length > 0,
        );
        const first = controls[0];
        const last = controls.at(-1);
        if (!controls.includes(document.activeElement)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        } else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <button
        type="button"
        className="app-modal-handle"
        tabIndex={-1}
        aria-hidden="true"
        onClick={(event) => {
          if (event.detail === 0 || !dragMoved.current) onClose();
          dragMoved.current = false;
        }}
        onPointerDown={(event) => {
          gesture.current = { x: event.clientX, y: event.clientY };
          dragMoved.current = false;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!gesture.current) return;
          const distance = Math.max(0, event.clientY - gesture.current.y);
          if (distance > 6 || Math.abs(event.clientX - gesture.current.x) > 6)
            dragMoved.current = true;
          setDragOffset(distance);
        }}
        onPointerUp={(event) => {
          const start = gesture.current;
          gesture.current = null;
          setDragOffset(0);
          if (
            start &&
            event.clientY - start.y > 60 &&
            Math.abs(event.clientX - start.x) < 40
          )
            onClose();
        }}
        onPointerCancel={() => {
          gesture.current = null;
          setDragOffset(0);
        }}
      >
        <span />
      </button>
      <header className="app-modal-header">
        {onBack && (
          <button
            type="button"
            className="app-modal-back"
            onClick={onBack}
            aria-label={backLabel}
          >
            <Icon name="arrow" />
          </button>
        )}
        <div className="app-modal-header-copy">
          <h2 id={titleId} ref={titleRef} tabIndex={-1}>
            {onTitleClick ? (
              <button
                type="button"
                className="app-modal-title-trigger"
                onClick={onTitleClick}
                onKeyDown={(event) => {
                  if (event.repeat) event.preventDefault();
                }}
              >
                {title}
              </button>
            ) : (
              title
            )}
          </h2>
          {description && (hasPlainDescription
            ? <p id={descriptionId}>{description}</p>
            : <div className="app-modal-description">{description}</div>)}
        </div>
        {headerAction && <div className="app-modal-header-action">{headerAction}</div>}
        <button
          ref={closeRef}
          type="button"
          className="app-modal-close"
          onClick={onClose}
          aria-label={ui.close}
          autoFocus={initialFocus === "close"}
        >
          <Icon name="close" />
        </button>
      </header>
      <div ref={bodyRef} className="app-modal-body">
        {children}
      </div>
    </dialog>
  );
}
