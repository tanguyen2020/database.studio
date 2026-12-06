// Where a dropdown list anchored to a field should go: below it when there is room,
// above it when the space below is short and there is more above (a field near the
// bottom of a short window / dialog), never taller than the room it gets.
export interface PopupPlace {
  left: number
  width: number
  /** set when the list opens downwards */
  top?: number
  /** set when the list opens upwards (distance from the viewport's bottom) */
  bottom?: number
  maxHeight: number
}

export function placePopup(
  field: { top: number; bottom: number; left: number; width: number },
  viewportHeight: number,
  wanted: number,
  opts: { gap?: number; margin?: number; minWidth?: number } = {},
): PopupPlace {
  const gap = opts.gap ?? 4
  const margin = opts.margin ?? 8
  const below = viewportHeight - field.bottom - gap - margin
  const above = field.top - gap - margin
  const width = Math.max(field.width, opts.minWidth ?? 0)
  const up = below < Math.min(wanted, 160) && above > below
  const maxHeight = Math.max(80, Math.min(wanted, up ? above : below))
  return up
    ? { left: field.left, width, bottom: viewportHeight - field.top + gap, maxHeight }
    : { left: field.left, width, top: field.bottom + gap, maxHeight }
}

/** Scroll `item` into view inside `list` only — Element.scrollIntoView would also
 *  scroll the page / dialog behind a position:fixed list (and that scroll closed it). */
export function revealInList(list: HTMLElement, item: HTMLElement | undefined) {
  if (!item) return
  const top = item.offsetTop
  const bottom = top + item.offsetHeight
  if (top < list.scrollTop) list.scrollTop = top
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight
}
