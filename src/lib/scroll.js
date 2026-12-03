// Scrolling helpers that stay inside a panel's own scroll container.
//
// `element.scrollIntoView()` scrolls every scrollable ancestor — including
// the page. On narrow screens the side panels are stacked under the board and
// the page itself scrolls, so a chat auto-scroll would yank the board out of
// view on every new message. These helpers only move the nearest scrollable
// ancestor of the element.

const SCROLLABLE = /(auto|scroll|overlay)/;

/**
 * Closest ancestor that scrolls vertically, or null when there is none
 * below the document (the page scroller is never returned).
 */
export const findScrollParent = (element) => {
  let node = element?.parentElement ?? null;
  while (node && node !== document.body && node !== document.documentElement) {
    if (SCROLLABLE.test(getComputedStyle(node).overflowY)) return node;
    node = node.parentElement;
  }
  return null;
};

/**
 * scrollTop that brings an element fully into view with minimal movement
 * (the `block: "nearest"` rule). Elements taller than the container are
 * aligned to its top.
 */
export const nearestScrollTop = ({
  scrollTop,
  containerTop,
  containerHeight,
  elementTop,
  elementHeight,
}) => {
  const offset = elementTop - containerTop;
  if (offset < 0) return scrollTop + offset;
  const overflow = offset + elementHeight - containerHeight;
  if (overflow > 0) return scrollTop + Math.min(offset, overflow);
  return scrollTop;
};

/** Scroll the element's own scroll container to its end. */
export const scrollContainerToEnd = (element, behavior = "smooth") => {
  const container = findScrollParent(element);
  if (!container) return;
  container.scrollTo({ top: container.scrollHeight, behavior });
};

/** Like scrollIntoView({ block: "nearest" }) but never scrolls the page. */
export const scrollIntoViewWithin = (element, behavior = "smooth") => {
  const container = findScrollParent(element);
  if (!container) return;
  const containerRect = container.getBoundingClientRect();
  const elementRect = element.getBoundingClientRect();
  const top = nearestScrollTop({
    scrollTop: container.scrollTop,
    containerTop: containerRect.top + container.clientTop,
    containerHeight: container.clientHeight,
    elementTop: elementRect.top,
    elementHeight: elementRect.height,
  });
  if (top !== container.scrollTop) container.scrollTo({ top, behavior });
};

/** Matches the stacked (non-column) layout of App — below Tailwind's `lg`. */
export const NARROW_LAYOUT_QUERY = "(max-width: 1023.98px)";

/**
 * On narrow screens the board can be scrolled out of view while the user
 * taps a move in the history or a line in a chat card. Bring it back into
 * view (page scroll) when it is not fully visible; no-op on wide layouts.
 */
export const revealOnNarrowScreen = (element) => {
  if (!element || typeof window.matchMedia !== "function") return;
  if (!window.matchMedia(NARROW_LAYOUT_QUERY).matches) return;
  const rect = element.getBoundingClientRect();
  if (rect.top >= 0 && rect.bottom <= window.innerHeight) return;
  element.scrollIntoView({ behavior: "smooth", block: "start" });
};
