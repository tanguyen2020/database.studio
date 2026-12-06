// Auto-layout of the ER diagram. Pure (dagre + arithmetic) → unit-testable.
//
// Tables that take part in a relationship are laid out by dagre (children before
// the parents they reference). Tables with no relationship used to go through dagre
// too, which stacks them in ONE tall column — fitting that column into the window
// shrank the whole diagram until the text was unreadable. They are now packed into
// a grid (shortest column first, like a masonry wall) next to / under the related
// tables, sized so the whole diagram comes out close to the window's shape.
import Dagre from '@dagrejs/dagre'

export type ErDirection = 'LR' | 'TB'

export interface LayoutBox {
  id: string
  w: number
  h: number
}
export interface LayoutEdge {
  /** the table holding the foreign key (child) */
  from: string
  /** the referenced table (parent) */
  to: string
}
export interface LayoutOptions {
  direction?: ErDirection
  /** width / height of the window the diagram is shown in */
  aspect?: number
  /** space between tables in the grid */
  gap?: number
}
export type Positions = Record<string, { x: number; y: number }>

interface Bounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

function boundsOf(pos: Positions, boxes: LayoutBox[]): Bounds | null {
  let b: Bounds | null = null
  for (const box of boxes) {
    const p = pos[box.id]
    if (!p) continue
    if (!b) b = { minX: p.x, minY: p.y, maxX: p.x + box.w, maxY: p.y + box.h }
    else {
      b.minX = Math.min(b.minX, p.x)
      b.minY = Math.min(b.minY, p.y)
      b.maxX = Math.max(b.maxX, p.x + box.w)
      b.maxY = Math.max(b.maxY, p.y + box.h)
    }
  }
  return b
}

/** dagre layout of the related tables, moved so its top-left corner is (0, 0) */
function layoutRelated(boxes: LayoutBox[], edges: LayoutEdge[], direction: ErDirection): Positions {
  if (!boxes.length) return {}
  const g = new Dagre.graphlib.Graph({ multigraph: true })
  // ranksep leaves room for the orthogonal routes (and their crow's feet) between
  // tables; edgesep keeps parallel lines from merging.
  g.setGraph(direction === 'LR' ? { rankdir: 'LR', nodesep: 48, ranksep: 140, edgesep: 24 } : { rankdir: 'TB', nodesep: 90, ranksep: 90, edgesep: 24 })
  g.setDefaultEdgeLabel(() => ({}))
  for (const b of boxes) g.setNode(b.id, { width: b.w, height: b.h })
  edges.forEach((e, i) => {
    // Rank the child (FK holder) before the referenced parent so, laid out left to
    // right, their column anchors (source right / target left) face each other.
    if (e.from !== e.to) g.setEdge(e.from, e.to, {}, `e${i}`)
  })
  Dagre.layout(g)
  const pos: Positions = {}
  for (const b of boxes) {
    const n = g.node(b.id)
    pos[b.id] = { x: (n?.x ?? 0) - b.w / 2, y: (n?.y ?? 0) - b.h / 2 }
  }
  const bb = boundsOf(pos, boxes)!
  for (const id of Object.keys(pos)) pos[id] = { x: pos[id].x - bb.minX, y: pos[id].y - bb.minY }
  return pos
}

/** Pack `boxes` into `cols` columns, each new table into the shortest column. */
function masonry(boxes: LayoutBox[], cols: number, colW: number, gap: number, x0: number, y0: number): Positions {
  const heights = new Array(Math.max(1, cols)).fill(0)
  const pos: Positions = {}
  for (const b of boxes) {
    let c = 0
    for (let i = 1; i < heights.length; i++) if (heights[i] < heights[c]) c = i
    pos[b.id] = { x: x0 + c * (colW + gap), y: y0 + heights[c] }
    heights[c] += b.h + gap
  }
  return pos
}

export function layoutDiagram(boxes: LayoutBox[], edges: LayoutEdge[], opts: LayoutOptions = {}): Positions {
  const direction = opts.direction ?? 'LR'
  const aspect = Math.min(3, Math.max(0.6, opts.aspect ?? 16 / 10))
  const gap = opts.gap ?? 48
  const ids = new Set(boxes.map((b) => b.id))
  const used = edges.filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to)
  const linked = new Set(used.flatMap((e) => [e.from, e.to]))
  const related = boxes.filter((b) => linked.has(b.id))
  // largest first: the wall packs tighter
  const loose = boxes.filter((b) => !linked.has(b.id)).sort((a, b) => b.h - a.h || a.id.localeCompare(b.id))

  const pos = layoutRelated(related, used, direction)
  if (!loose.length) return pos

  const colW = Math.max(...loose.map((b) => b.w))
  const looseArea = loose.reduce((s, b) => s + (colW + gap) * (b.h + gap), 0)
  const rel = boundsOf(pos, related)
  const relW = rel ? rel.maxX - rel.minX : 0
  const relH = rel ? rel.maxY - rel.minY : 0
  // the size the whole diagram should have to match the window's shape
  const area = relW * relH + looseArea
  const targetW = Math.sqrt(area * aspect)
  const targetH = Math.sqrt(area / aspect)

  if (!rel) {
    const cols = Math.max(1, Math.min(loose.length, Math.round(targetW / (colW + gap))))
    return masonry(loose, cols, colW, gap, 0, 0)
  }
  // Related tables already as tall as the target → put the loose ones beside them;
  // otherwise underneath. Either way the wall gets as many columns as the space
  // the target shape leaves for it.
  if (relH >= targetH * 0.8) {
    const freeW = Math.max(colW, targetW - relW - gap * 2)
    const cols = Math.max(1, Math.min(loose.length, Math.round(freeW / (colW + gap))))
    return { ...pos, ...masonry(loose, cols, colW, gap, relW + gap * 2, 0) }
  }
  const wallW = Math.max(relW, targetW)
  const cols = Math.max(1, Math.min(loose.length, Math.floor((wallW + gap) / (colW + gap))))
  return { ...pos, ...masonry(loose, cols, colW, gap, 0, relH + gap * 2) }
}
