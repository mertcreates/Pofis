"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import type { ResolvedMealImage } from "@/lib/meals/images";
import { ui } from "@/lib/ui-text.js";
import { getMealDishPopoverPosition, type DishPopoverPlacement } from "./dish-popover-position";

/**
 * Renders the floating dish photo preview directly beside its trigger using the
 * modal dialog's top layer so `preserveMealHeight` stays undisturbed.
 */
export function DishPreviewPopover({
  dishName,
  image,
  anchor,
  preferredSide = "bottom",
  onClose,
  onPointerEnter,
  onPointerLeave,
  onImageError,
}: {
  dishName: string;
  image: ResolvedMealImage;
  anchor: HTMLElement;
  preferredSide?: "top" | "bottom";
  onClose: () => void;
  onPointerEnter?: () => void;
  onPointerLeave?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onImageError: (src: string) => void;
}) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<DishPopoverPlacement | null>(null);
  const portalTarget = typeof document === "undefined"
    ? null
    : (anchor.closest("dialog") ?? document.body);

  useLayoutEffect(() => {
    const node = popoverRef.current;
    if (!node) return;
    if (typeof node.showPopover === "function") {
      try {
        if (!node.matches(":popover-open")) node.showPopover();
      } catch {
        // Ignore when browser or test DOM lacks native Popover API.
      }
    }
    return () => {
      if (typeof node.hidePopover === "function") {
        try {
          if (node.matches(":popover-open")) node.hidePopover();
        } catch {
          // Ignore teardown if the node is already disconnected.
        }
      }
    };
  }, [portalTarget]);

  useLayoutEffect(() => {
    function update() {
      const pop = popoverRef.current;
      if (!pop || !anchor.isConnected) return;
      const bounds = anchor.getBoundingClientRect();
      const viewport = {
        width: document.documentElement.clientWidth || window.innerWidth,
        height: window.innerHeight,
      };
      if (bounds.bottom <= 0 || bounds.top >= viewport.height || bounds.right <= 0 || bounds.left >= viewport.width) {
        onClose();
        return;
      }
      const popRect = pop.getBoundingClientRect();
      const next = getMealDishPopoverPosition(
        bounds,
        {
          width: popRect.width || pop.offsetWidth || 204,
          height: popRect.height || pop.offsetHeight || 156,
        },
        viewport,
        preferredSide,
      );
      setPlacement((current) =>
        current?.left === next.left
        && current.top === next.top
        && current.side === next.side
        && current.caretLeft === next.caretLeft
          ? current
          : next,
      );
    }

    update();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(anchor);
    if (popoverRef.current) observer?.observe(popoverRef.current);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [anchor, dishName, image.src, preferredSide, onClose]);

  if (!portalTarget) return null;

  const style = {
    left: placement?.left ?? 0,
    top: placement?.top ?? 0,
    visibility: placement ? "visible" : "hidden",
    "--caret-left": `${placement?.caretLeft ?? 96}px`,
  } as CSSProperties;

  return createPortal(
    <div
      ref={popoverRef}
      popover="manual"
      role="tooltip"
      aria-label={ui.mealLabels.photoPreview(dishName)}
      className="meal-dish-popover"
      data-side={placement?.side ?? preferredSide}
      style={style}
      onClick={onClose}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <span className="meal-dish-popover-caret" aria-hidden="true" />
      <img
        className="meal-dish-popover-img"
        src={image.src}
        alt={dishName}
        decoding="async"
        onError={() => {
          onImageError(image.src);
          onClose();
        }}
      />
    </div>,
    portalTarget,
  );
}
