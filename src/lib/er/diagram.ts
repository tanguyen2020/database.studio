// ER diagram membership + drop-position math (AUDIT-3 · item 1). Pure → unit-testable.
// A diagram either shows ALL tables of the schema (`included === undefined`, the
// default "View ER Diagram") or a chosen SUBSET (`included` is an array, possibly
// empty for a blank canvas built up by dragging tables in from the sidebar).

export interface XY {
  x: number
  y: number
}

/** What is in focus on the canvas — a hovered table and/or a hovered/selected
 *  relationship. Shared by every edge so only the related lines light up. */
export interface ErHighlight {
  node: string | null
  edge: string | null
}

/** Horizontal offset (px) of each relationship's vertical run, so several lines
 *  leaving the same table do not share one trunk and read as a single merged line.
 *  Lines are fanned out around the midpoint in the order of their FK column in the
 *  table (top row → leftmost lane), which keeps them from crossing each other.
 *  `edges` = [edge id, source table, FK column]; `columnOrder` gives the row index. */
export function laneOffsets(
  edges: [id: string, source: string, column: string][],
  columnOrder: (table: string, column: string) => number,
  spacing = 14,
): Record<string, number> {
  const bySource = new Map<string, { id: string; row: number }[]>()
  for (const [id, source, column] of edges) {
    const list = bySource.get(source) ?? []
    list.push({ id, row: columnOrder(source, column) })
    bySource.set(source, list)
  }
  const out: Record<string, number> = {}
  for (const list of bySource.values()) {
    list.sort((a, b) => a.row - b.row || a.id.localeCompare(b.id))
    const mid = (list.length - 1) / 2
    list.forEach((e, i) => (out[e.id] = (i - mid) * spacing))
  }
  return out
}

export interface Viewport {
  x: number
  y: number
  zoom: number
}

/** Tables to render, honoring the included-set model. */
export function visibleTables<T extends { name: string }>(all: T[], included?: string[]): T[] {
  if (included === undefined) return all
  const set = new Set(included)
  return all.filter((t) => set.has(t.name))
}

/** Add a table to the diagram. In all-tables mode (undefined) it's already shown,
 *  so this is a no-op; in subset mode it unions the name in. */
export function addTable(included: string[] | undefined, name: string): string[] | undefined {
  if (included === undefined) return undefined
  return included.includes(name) ? included : [...included, name]
}

/** Remove a table. All-tables mode materializes to "all except this one". */
export function removeTable(
  included: string[] | undefined,
  allNames: string[],
  name: string,
): string[] {
  const base = included ?? allNames
  return base.filter((n) => n !== name)
}

/** A hand-drawn connection from SvelteFlow's `onconnect` (source/target = table
 *  node ids; *Handle = column anchor ids). */
export interface RelConnection {
  source: string
  target: string
  sourceHandle?: string | null
  targetHandle?: string | null
}

/** A relationship (child.from_column → parent.to_column). */
export interface Rel {
  from_table: string
  from_column: string
  to_table: string
  to_column: string
}

/** A table with its column list (name + pk flag) — enough to resolve a default
 *  anchor column for a forgiving drop. */
export interface AnchorTable {
  name: string
  columns: { name: string; pk?: boolean }[]
}

/** The column a table anchors on when a drop didn't land on a precise column
 *  handle: its primary key, else its first column, else empty. Pure. */
export function keyColumn(tables: AnchorTable[], tableName: string): string {
  const t = tables.find((x) => x.name === tableName)
  if (!t) return ''
  return (t.columns.find((c) => c.pk) ?? t.columns[0])?.name ?? ''
}

/** Forgiving-drop resolution: fill any anchor-less side of a hand-drawn connection
 *  with that table's key column, so dropping anywhere on a table node (not a precise
 *  column dot) still yields a complete connection. A handle that isn't a real column
 *  of its table (empty, or the full-node `__node__` drop target) is treated as
 *  anchor-less → defaults to the key column. Pure → unit-testable. */
export function resolveConnection(conn: RelConnection, tables: AnchorTable[]): RelConnection {
  const resolveSide = (table: string, handle: string | null | undefined): string => {
    const t = tables.find((x) => x.name === table)
    const isColumn = !!handle && !!t?.columns.some((c) => c.name === handle)
    return isColumn ? (handle as string) : keyColumn(tables, table)
  }
  return {
    source: conn.source,
    target: conn.target,
    sourceHandle: resolveSide(conn.source, conn.sourceHandle),
    targetHandle: resolveSide(conn.target, conn.targetHandle),
  }
}

/** Validate a hand-drawn connection (Phase 3) into a relationship, or return null
 *  when it's incomplete (a node-level / anchor-less drop) or a duplicate of an
 *  existing schema FK or an already-pending relationship. Pure → unit-testable.
 *  Self-referencing (same table) is allowed as long as the columns differ. */
export function relationshipFromConnection(conn: RelConnection, existing: Rel[], pending: Rel[]): Rel | null {
  const from_table = conn.source
  const to_table = conn.target
  const from_column = conn.sourceHandle ?? ''
  const to_column = conn.targetHandle ?? ''
  if (!from_table || !to_table || !from_column || !to_column) return null
  if (from_table === to_table && from_column === to_column) return null
  const same = (r: Rel) =>
    r.from_table === from_table && r.from_column === from_column && r.to_table === to_table && r.to_column === to_column
  if (existing.some(same) || pending.some(same)) return null
  return { from_table, from_column, to_table, to_column }
}

/** Convert a screen drop point to flow-canvas coordinates given the pane rect
 *  and the current viewport (pan x/y + zoom). Mirrors xyflow's screenToFlow. */
export function flowPosition(clientX: number, clientY: number, rect: { left: number; top: number }, vp: Viewport): XY {
  const zoom = vp.zoom || 1
  return {
    x: (clientX - rect.left - vp.x) / zoom,
    y: (clientY - rect.top - vp.y) / zoom,
  }
}

/** The viewport a diagram opens at: the whole diagram when it fits at a zoom the
 *  text can still be read at (centred, never enlarged past 100%); otherwise that
 *  readable zoom, anchored at the top-left where the related tables are laid out —
 *  the rest is a drag / scroll away. Shrinking everything to fit made the text
 *  unreadable on any real schema. */
export function readableViewport(
  bounds: { x: number; y: number; width: number; height: number },
  pane: { width: number; height: number },
  opts: { minZoom?: number; maxZoom?: number; padding?: number } = {},
): Viewport {
  const minZoom = opts.minZoom ?? 0.75
  const maxZoom = opts.maxZoom ?? 1
  const pad = opts.padding ?? 32
  const fit = Math.min((pane.width - pad * 2) / Math.max(1, bounds.width), (pane.height - pad * 2) / Math.max(1, bounds.height))
  const zoom = Math.min(maxZoom, Math.max(minZoom, fit))
  if (fit >= minZoom) {
    return {
      zoom,
      x: (pane.width - bounds.width * zoom) / 2 - bounds.x * zoom,
      y: (pane.height - bounds.height * zoom) / 2 - bounds.y * zoom,
    }
  }
  return { zoom, x: pad - bounds.x * zoom, y: pad - bounds.y * zoom }
}

/** Tables related to each table (either direction), for "focus on a table". */
export function neighborsOf(fks: { from_table: string; to_table: string }[]): Record<string, string[]> {
  const out: Record<string, Set<string>> = {}
  for (const fk of fks) {
    if (fk.from_table === fk.to_table) continue
    ;(out[fk.from_table] ??= new Set()).add(fk.to_table)
    ;(out[fk.to_table] ??= new Set()).add(fk.from_table)
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v].sort()]))
}
