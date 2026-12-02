export interface DishAnchorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface DishPopoverPlacement {
  left: number;
  top: number;
  side: "top" | "bottom";
  caretLeft: number;
}

/**
 * Computes viewport-clamped floating preview coordinates and caret offset
 * so the dish photo opens immediately next to the clicked or hovered item.
 */
export function getMealDishPopoverPosition(
  anchor: DishAnchorRect,
  popover: { width: number; height: number },
  viewport: { width: number; height: number },
  preferredSide: "top" | "bottom" = "bottom",
): DishPopoverPlacement {
  const margin = 8;
  const gap = 8;
  const anchorBottom = anchor.top + anchor.height;
  const anchorCenter = anchor.left + anchor.width / 2;
  const spaceAbove = Math.max(0, anchor.top - gap - margin);
  const spaceBelow = Math.max(0, viewport.height - anchorBottom - gap - margin);

  const side: "top" | "bottom" = preferredSide === "top"
    ? (spaceAbove >= popover.height || spaceAbove >= spaceBelow ? "top" : "bottom")
    : (spaceBelow >= popover.height || spaceBelow >= spaceAbove ? "bottom" : "top");

  const maxLeft = Math.max(margin, viewport.width - popover.width - margin);
  const left = Math.round(Math.max(margin, Math.min(anchorCenter - popover.width / 2, maxLeft)));

  const rawTop = side === "bottom"
    ? anchorBottom + gap
    : anchor.top - gap - popover.height;
  const maxTop = Math.max(margin, viewport.height - popover.height - margin);
  const top = Math.round(Math.max(margin, Math.min(rawTop, maxTop)));

  const maxCaret = Math.max(16, popover.width - 16);
  const caretLeft = Math.round(Math.max(16, Math.min(anchorCenter - left, maxCaret)));

  return { left, top, side, caretLeft };
}
