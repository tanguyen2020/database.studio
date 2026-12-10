<script lang="ts">
  // ER Diagram (Phase 5 · T8) — SvelteFlow + dagre. Fetch schema (tables+cols+FK),
  // custom table nodes, FK edges, auto-layout, zoom/pan/minimap, toggle columns,
  // export PNG/SVG/Mermaid. Toolbar port dòng 1257-1276.
  import '@xyflow/svelte/dist/style.css'
  import { kbd } from '$lib/keys/label'
  import Icon from '$lib/components/Icon.svelte'
  import { untrack } from 'svelte'
  import { SvelteFlow, Background, BackgroundVariant, Controls, MiniMap, ConnectionLineType, type Node, type Edge } from '@xyflow/svelte'
  import { layoutDiagram, type ErDirection } from '$lib/er/layout'
  import ErFlowBridge from './er/ErFlowBridge.svelte'
  import * as ipc from '$lib/ipc'
  import { toasts } from '$lib/stores/toast.svelte'
  import { toMermaid, toSvg, tableSize, ER_SVG_DARK, ER_SVG_LIGHT, type ErSvgPalette, type ErTable } from '$lib/er/mermaid'
  import { resolveCssColor } from '$lib/editor/color'
  import { addTable, removeTable, flowPosition, laneOffsets, neighborsOf, visibleTables, relationshipFromConnection, resolveConnection, type ErHighlight, type Viewport, type RelConnection } from '$lib/er/diagram'
  import ErTableNode from './er/ErTableNode.svelte'
  import ErEdge from './er/ErEdge.svelte'
  import { ui } from '$lib/stores/ui.svelte'
  import { connections } from '$lib/stores/connections.svelte'
  import { tabs } from '$lib/stores/tabs.svelte'
  import { genForeignKey } from '$lib/sql/ddl'
  import { IS_TAURI } from '$lib/demo'
  import type { TabState } from '$lib/types'

  interface Props {
    tab: TabState
  }
  let { tab }: Props = $props()

  const nodeTypes = { table: ErTableNode }
  const edgeTypes = { er: ErEdge }
  // Hovered table / hovered relationship — read by every ErEdge, so only the lines
  // that belong to what the pointer is on light up (the rest fade back).
  const hl = $state<ErHighlight>({ node: null, edge: null })
  const schema = $derived((tab.state as { schema?: string }).schema ?? '')

  let tables = $state<ErTable[]>([])
  let fks = $state<ipc.ForeignKey[]>([])
  let nodes = $state.raw<Node[]>([])
  let edges = $state.raw<Edge[]>([])
  let showAll = $state(true)
  let error = $state<string | null>(null)

  // AUDIT-3 item 1 — drag & drop tables from the sidebar. `included` (in tab.state)
  // is undefined for the default "all tables" view, or an explicit subset for a
  // diagram the user builds by dragging. `viewport` is bound so drop points map
  // to canvas coordinates.
  const included = $derived((tab.state as { included?: string[] }).included)
  let viewport = $state<Viewport>({ x: 0, y: 0, zoom: 1 })
  let paneEl = $state<HTMLDivElement | null>(null)

  // T20 — create-relationship + Save-to-DB + in-tab Ctrl+F
  const system = $derived(connections.byId(tab.connectionId)?.system ?? 'postgres')
  let pendingFks = $state<ipc.ForeignKey[]>([])
  let relOpen = $state(false)
  let relFromTable = $state('')
  let relFromCol = $state('')
  let relToTable = $state('')
  let relToCol = $state('')
  let search = $state('')
  let searchEl = $state<HTMLInputElement | null>(null)
  const fromCols = $derived(tables.find((t) => t.name === relFromTable)?.columns.map((c) => c.name) ?? [])
  const toCols = $derived(tables.find((t) => t.name === relToTable)?.columns.map((c) => c.name) ?? [])

  // View settings, kept with the tab: layout direction, partitions shown, minimap.
  type ViewState = { direction?: ErDirection; showPartitions?: boolean; minimap?: boolean }
  const view = $derived(tab.state as ViewState)
  const direction = $derived<ErDirection>(view.direction ?? 'LR')
  const showPartitions = $derived(view.showPartitions ?? false)
  const showMinimap = $derived(view.minimap ?? true)
  function setView(patch: ViewState) {
    tab.state = { ...(tab.state as object), ...patch }
    tabs.schedulePersist()
  }
  // partitions of another table (PostgreSQL) are hidden unless asked for
  const partitionCount = $derived(tables.filter((t) => t.partitionOf).length)
  const diagramTables = $derived(showPartitions ? tables : tables.filter((t) => !t.partitionOf))
  // tables related to each table — a hovered table lights up its neighbours
  const neighbors = $derived(neighborsOf([...fks, ...pendingFks]))

  const summary = $derived(
    `${diagramTables.length} tables · ${fks.length + pendingFks.length} relationships` +
      (partitionCount && !showPartitions ? ` · ${partitionCount} partition${partitionCount === 1 ? '' : 's'} hidden` : ''),
  )

  // viewport actions from inside <SvelteFlow> (see ErFlowBridge)
  let flowApi: { fitAll: () => void; fitReadable: () => void } | null = null
  let fitTick = $state(0)
  /** re-open the diagram at a readable zoom once the new layout is on screen */
  const refit = () => fitTick++

  function resetLayout() {
    const st = { ...(tab.state as object) } as Record<string, unknown>
    delete st.positions
    delete st.sizes
    tab.state = st as typeof tab.state
    layout()
    refit()
    tabs.schedulePersist()
  }
  function setDirection(d: ErDirection) {
    if (d === direction) return
    setView({ direction: d })
    resetLayout()
  }
  function togglePartitions() {
    setView({ showPartitions: !showPartitions })
    layout()
    refit()
  }

  function addRelationship() {
    if (!relFromTable || !relFromCol || !relToTable || !relToCol) {
      toasts.error('Pick from/to table + column')
      return
    }
    pendingFks = [
      ...pendingFks,
      { name: `fk_${relFromTable}_${relFromCol}`, from_table: relFromTable, from_column: relFromCol, to_table: relToTable, to_column: relToCol },
    ]
    relOpen = false
    relFromCol = ''
    relToCol = ''
    layout()
  }

  // Phase 3 — hand-drawn relationship. Svelte Flow's connection system (pointer-
  // based, touch-safe) drives the drag: grabbing a column's source anchor draws a
  // temp line to the cursor, and dropping on another column's target anchor fires
  // `onconnect` with the endpoints. We turn that into a pending FK (child.col →
  // parent.col) — same model + arrow style as the "+ Relationship" builder — so the
  // existing FK/edge rendering (layout/edgeFor) is reused untouched. An invalid drop
  // (not on an anchor) never fires onconnect, so the temp line just disappears.
  function onConnect(conn: RelConnection) {
    // Forgiving drop: if the pointer landed on a table node (not a precise column
    // anchor), default the missing side to that table's PK (or first column) so the
    // relationship still resolves and the arrow persists — i.e. dropping anywhere on
    // table B works whether or not B already has FKs.
    const resolved = resolveConnection(conn, tables)
    const rel = relationshipFromConnection(resolved, fks, pendingFks)
    if (!rel) {
      // Already related (schema FK or a pending one) → the arrow is already on the
      // canvas; nothing to add. Only truly incomplete drops are silent.
      if (resolved.source && resolved.target) toasts.success('Relationship already exists')
      return
    }
    pendingFks = [...pendingFks, { name: `fk_${rel.from_table}_${rel.from_column}`, ...rel }]
    layout()
    toasts.success(`Relationship ${rel.from_table}.${rel.from_column} → ${rel.to_table}.${rel.to_column} (unsaved — use “Save to DB”)`)
  }

  function saveToDb() {
    if (!pendingFks.length || !tab.connectionId) return
    const sql = pendingFks.map((fk) => genForeignKey(system, schema, fk)).join('\n')
    tabs.openSqlTab({ connectionId: tab.connectionId, title: `Add Relationships · ${schema}`, query: `-- Review carefully before running\n${sql}` })
  }

  function applySearch() {
    const s = search.trim().toLowerCase()
    nodes = nodes.map((n) => ({ ...n, style: !s || n.id.toLowerCase().includes(s) ? '' : 'opacity:0.25' }))
  }

  async function load() {
    if (!tab.connectionId) return
    error = null
    try {
      const tbls = await ipc.listTables(tab.connectionId, schema)
      const real = tbls.filter((t) => t.kind === 'table')
      const withCols: ErTable[] = []
      for (const t of real) {
        const cols = await ipc.listColumns(tab.connectionId, schema, t.name)
        withCols.push({
          name: t.name,
          columns: cols.map((c) => ({ name: c.name, type: c.data_type, pk: c.is_pk, fk: c.is_fk })),
          partitionOf: t.partition_of ?? undefined,
        })
      }
      tables = withCols
      fks = await ipc.listForeignKeys(tab.connectionId, schema).catch(() => [])
      layout()
      refit()
    } catch (e) {
      error = String(e)
    }
  }

  function layout() {
    const shown = visibleTables(diagramTables, included)
    // related tables by dagre, the rest packed into a wall — the whole diagram
    // shaped like the canvas (see $lib/er/layout)
    const rect = paneEl?.getBoundingClientRect()
    const computed = layoutDiagram(
      shown.map((t) => {
        const s = tableSize(t, showAll)
        return { id: t.name, w: s.w, h: s.h }
      }),
      [...fks, ...pendingFks].map((fk) => ({ from: fk.from_table, to: fk.to_table })),
      { direction, aspect: rect && rect.height ? rect.width / rect.height : 16 / 10 },
    )
    const saved = (tab.state as { positions?: Record<string, { x: number; y: number }> }).positions ?? {}
    const savedSizes = (tab.state as { sizes?: Record<string, { width: number; height: number }> }).sizes ?? {}
    const pos: Record<string, { x: number; y: number }> = {}
    nodes = shown.map((t) => {
      // a position the user dragged the table to wins (kept in tab.state)
      const p = saved[t.name] ?? computed[t.name] ?? { x: 0, y: 0 }
      pos[t.name] = p
      // a size the user resized the table to — otherwise sized by its content
      const sz = savedSizes[t.name]
      return {
        id: t.name,
        type: 'table',
        position: p,
        width: sz?.width,
        height: sz?.height,
        data: { table: t, showAll, onResizeEnd: saveLayout, onRemove: () => removeFromDiagram([t.name]), hl, neighbors },
      }
    })
    // Anchor each edge to the ACTUAL columns: the FK column (child, source) → the
    // referenced PK column (parent, target). The arrowhead sits at the PK end — the
    // standard "FK references PK" direction. Fall back to the node-level handle only
    // if a column isn't present (so the edge still renders).
    const hasCol = (table: string, col: string) =>
      tables.find((t) => t.name === table)?.columns.some((c) => c.name === col) ?? false
    // ErEdge draws the route + crow's-foot ends; the label only shows while the
    // relationship is in focus (see ErEdge), so a dense schema stays readable.
    const shownFks = fks.filter((fk) => pos[fk.to_table] && pos[fk.from_table])
    const shownPending = pendingFks.filter((fk) => pos[fk.to_table] && pos[fk.from_table])
    const lanes = laneOffsets(
      [
        ...shownFks.map((fk, i): [string, string, string] => [`fk-${i}`, fk.from_table, fk.from_column]),
        ...shownPending.map((fk, i): [string, string, string] => [`pfk-${i}`, fk.from_table, fk.from_column]),
      ],
      (table, col) => tables.find((t) => t.name === table)?.columns.findIndex((c) => c.name === col) ?? 0,
    )
    const edgeFor = (fk: ipc.ForeignKey, i: number, pending: boolean): Edge => ({
      id: pending ? `pfk-${i}` : `fk-${i}`,
      type: 'er',
      source: fk.from_table,
      target: fk.to_table,
      sourceHandle: hasCol(fk.from_table, fk.from_column) ? fk.from_column : undefined,
      targetHandle: hasCol(fk.to_table, fk.to_column) ? fk.to_column : undefined,
      ariaLabel: `${fk.from_table}.${fk.from_column} references ${fk.to_table}.${fk.to_column}`,
      data: { label: `${fk.from_column} → ${fk.to_column} · N:1`, pending, hl, lane: lanes[pending ? `pfk-${i}` : `fk-${i}`] ?? 0 },
    })
    edges = [...shownFks.map((fk, i) => edgeFor(fk, i, false)), ...shownPending.map((fk, i) => edgeFor(fk, i, true))]
  }

  // re-render node data khi toggle showAll (giữ vị trí)
  function applyShowAll() {
    nodes = nodes.map((n) => ({ ...n, data: { ...(n.data as object), showAll } }))
  }

  // #2 — Persist vị trí node vào tab.state.positions (kéo xong → lưu, debounce
  // qua tabs.schedulePersist) → mở lại tab giữ đúng layout cũ.
  function saveLayout() {
    const p: Record<string, { x: number; y: number }> = {}
    const sz: Record<string, { width: number; height: number }> = {}
    for (const n of nodes) {
      p[n.id] = { x: n.position.x, y: n.position.y }
      // Persist a manually-resized size (skip auto-sized nodes → stay content-sized).
      if (n.width && n.height) sz[n.id] = { width: n.width, height: n.height }
    }
    tab.state = { ...(tab.state as object), positions: p, sizes: sz }
    tabs.schedulePersist()
  }

  // Take tables OFF the diagram (the database is not touched). Works for a diagram
  // built by dragging and for the "all tables" view (which then becomes a subset).
  // Reached by Delete/Backspace on a selected table, the × on its header and the
  // right-click menu.
  function removeFromDiagram(names: string[]) {
    if (!names.length) return
    const gone = new Set(names)
    let inc = included
    const all = diagramTables.map((t) => t.name)
    for (const n of names) inc = removeTable(inc, all, n)
    const st = tab.state as { positions?: Record<string, unknown>; sizes?: Record<string, unknown> }
    const positions = { ...(st.positions ?? {}) }
    const sizes = { ...(st.sizes ?? {}) }
    for (const n of names) {
      delete positions[n]
      delete sizes[n]
    }
    pendingFks = pendingFks.filter((f) => !gone.has(f.from_table) && !gone.has(f.to_table))
    tab.state = { ...(tab.state as object), included: inc, positions, sizes }
    nodeMenu = null
    layout()
    tabs.schedulePersist()
  }
  // Delete/Backspace: remove the selected TABLES from the diagram; never let the key
  // delete a relationship line (that is a foreign key in the database).
  async function beforeDelete({ nodes: gone }: { nodes: { id: string }[] }) {
    removeFromDiagram(gone.map((n) => n.id))
    return false
  }
  let nodeMenu = $state<{ x: number; y: number; id: string } | null>(null)

  // Drop a table dragged from the Object Explorer onto the canvas (AUDIT-3 item 1).
  function onDrop(e: DragEvent) {
    e.preventDefault()
    const raw = e.dataTransfer?.getData('application/x-ds-er-table') || e.dataTransfer?.getData('text/plain')
    if (!raw || !paneEl) return
    let payload: { schema?: string; table?: string }
    try {
      payload = JSON.parse(raw)
    } catch {
      return
    }
    const name = payload.table
    if (!name || (payload.schema && payload.schema !== schema)) return
    // Accept even if the table list isn't loaded yet; only reject a name that is
    // known NOT to belong to this schema.
    if (tables.length && !tables.some((t) => t.name === name)) return
    const rect = paneEl.getBoundingClientRect()
    const p = flowPosition(e.clientX, e.clientY, rect, viewport)
    const saved = { ...((tab.state as { positions?: Record<string, { x: number; y: number }> }).positions ?? {}) }
    saved[name] = p
    tab.state = { ...(tab.state as object), included: addTable(included, name), positions: saved }
    layout()
    tabs.schedulePersist()
  }

  $effect(() => {
    void tab.connectionId
    untrack(() => void load())
  })

  function copyMermaid() {
    void navigator.clipboard.writeText(toMermaid(tables, fks)).then(() => toasts.success('Copied Mermaid'))
  }
  // Pick a save path via the native dialog (desktop). Returns null if cancelled.
  async function pickSavePath(filename: string, label: string, ext: string): Promise<string | null> {
    const { save } = await import('@tauri-apps/plugin-dialog')
    return save({ defaultPath: filename, filters: [{ name: label, extensions: [ext] }] })
  }

  // The export draws what is on the canvas NOW: where each table sits after any
  // dragging, its rendered width, the unsaved relationships, the PK+FK-only view
  // and the current theme's colours (resolved from the CSS variables).
  function exportPalette(): ErSvgPalette {
    const base = ui.theme === 'dark' ? ER_SVG_DARK : ER_SVG_LIGHT
    const host = paneEl ?? undefined
    const c = (name: string, fallback: string) => resolveCssColor(name, fallback, host)
    return {
      bg: c('--bg', base.bg),
      grid: c('--er-grid-dot', base.grid),
      card: c('--panel', base.card),
      header: c('--raised', base.header),
      border: c('--border2', base.border),
      rowBorder: c('--border', base.rowBorder),
      text: c('--text', base.text),
      muted: c('--muted', base.muted),
      edge: c('--er-edge-color', base.edge),
      pending: c('--success', base.pending),
      pk: c('--sacc-amber', base.pk),
      fk: c('--sacc-blue', base.fk),
      accent: c('--primary', base.accent),
    }
  }
  function exportSvg(): string {
    const pos: Record<string, { x: number; y: number }> = {}
    const sizes: Record<string, { w: number }> = {}
    for (const n of nodes) {
      pos[n.id] = { x: n.position.x, y: n.position.y }
      const w = n.measured?.width ?? n.width
      if (w) sizes[n.id] = { w }
    }
    return toSvg(visibleTables(diagramTables, included), fks, pos, { sizes, pending: pendingFks, showAll, palette: exportPalette() })
  }

  // SVG/PNG export. In the desktop app WebView2 can't do a real `<a download>`, so
  // save through the native dialog + backend write (text for SVG, base64 bytes for
  // PNG). In a plain browser, fall back to the blob download.
  async function downloadSvg() {
    const svg = exportSvg()
    const filename = `er_${schema || 'schema'}.svg`
    if (IS_TAURI) {
      try {
        const path = await pickSavePath(filename, 'SVG', 'svg')
        if (!path) return
        await ipc.writeTextFile(path, svg)
        toasts.success(`Exported → ${path}`)
      } catch (e) {
        toasts.error(`Export failed: ${e}`)
      }
    } else {
      triggerDownload(new Blob([svg], { type: 'image/svg+xml' }), filename)
    }
  }
  function downloadPng() {
    const svg = exportSvg()
    const filename = `er_${schema || 'schema'}.png`
    const img = new Image()
    img.onerror = () => toasts.error('Failed to render PNG')
    img.onload = () => {
      void (async () => {
        const canvas = document.createElement('canvas')
        canvas.width = img.width * 2
        canvas.height = img.height * 2
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.scale(2, 2)
        ctx.drawImage(img, 0, 0)
        if (IS_TAURI) {
          try {
            const path = await pickSavePath(filename, 'PNG', 'png')
            if (!path) return
            const b64 = canvas.toDataURL('image/png').split(',')[1] ?? ''
            await ipc.writeFileBase64(path, b64)
            toasts.success(`Exported → ${path}`)
          } catch (e) {
            toasts.error(`Export failed: ${e}`)
          }
        } else {
          canvas.toBlob((b) => b && triggerDownload(b, filename), 'image/png')
        }
      })()
    }
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)))
  }
  function triggerDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    // in the DOM while clicked, and the URL kept alive a while — revoking it right
    // after click() makes Chromium cancel the download now and then
    a.style.display = 'none'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
</script>

<svelte:window
  onkeydown={(e) => {
    // Only the visible diagram reacts — background tabs stay mounted (keep-alive).
    if (tab.id !== tabs.activeTabId && tab.id !== tabs.activeTabId1) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault()
      searchEl?.focus()
      searchEl?.select()
    }
  }}
/>
<div style="flex:1;display:flex;flex-direction:column;min-height:0">
  <div class="er-bar">
    <div class="er-bar-row">
      <span class="er-bar-schema">{schema || 'schema'}</span>
      <span class="er-bar-summary">{summary}</span>
      <div class="er-bar-group" role="group" aria-label="Edit and export" style="margin-left:auto">
      <button type="button" class="eg-btn" onclick={() => (relOpen = !relOpen)}>+ Relationship</button>
      {#if pendingFks.length}
        <button type="button" class="eg-btn er-save" onclick={saveToDb}>Save to DB ({pendingFks.length})</button>
      {/if}
      <button type="button" class="eg-btn" onclick={() => { showAll = !showAll; applyShowAll() }}>{showAll ? 'PK+FK only' : 'Show all columns'}</button>
      <button type="button" class="eg-btn" onclick={downloadPng}>PNG</button>
      <button type="button" class="eg-btn" onclick={downloadSvg}>SVG</button>
      <button type="button" class="eg-btn primary" onclick={copyMermaid}>Mermaid</button>
    </div>
    </div>
    <div class="er-bar-row">
      <label class="ds-search sm er-bar-find">
      <Icon name="search" size={12} />
      <input bind:this={searchEl} bind:value={search} oninput={applySearch} placeholder={kbd('Find table (Ctrl+F)…')} aria-label="Find table" spellcheck="false" />
    </label>
      <div class="er-bar-group" role="group" aria-label="View">
      <button type="button" class="eg-btn" onclick={() => flowApi?.fitAll()} title="Show the whole diagram">Fit</button>
      <button type="button" class="eg-btn" onclick={resetLayout} title="Forget dragged positions and sizes and lay the diagram out again">Reset layout</button>
      <span class="er-seg" role="radiogroup" aria-label="Layout direction">
        <button type="button" role="radio" aria-checked={direction === 'LR'} class:on={direction === 'LR'} onclick={() => setDirection('LR')} title="Lay out left to right">Horizontal</button>
        <button type="button" role="radio" aria-checked={direction === 'TB'} class:on={direction === 'TB'} onclick={() => setDirection('TB')} title="Lay out top to bottom">Vertical</button>
      </span>
      {#if partitionCount}
        <button type="button" class="eg-btn" aria-pressed={showPartitions} onclick={togglePartitions} title={showPartitions ? "Hide the partitions of other tables" : "Show the partitions of other tables"}>Partitions ({partitionCount})</button>
      {/if}
      <button type="button" class="eg-btn" aria-pressed={showMinimap} onclick={() => setView({ minimap: !showMinimap })} title={showMinimap ? 'Hide the overview map' : 'Show the overview map'}>Map</button>
    </div>
    </div>
  </div>
  {#if relOpen}
    <div style="flex:none;display:flex;align-items:flex-end;gap:var(--px-10);padding:var(--px-8) var(--px-14);border-bottom:var(--px-1) solid var(--border);background:var(--panel);flex-wrap:wrap">
      <span style="font-size:var(--px-11);color:var(--muted)">New FK: (child)</span>
      <label style="font-size:var(--px-10);color:var(--text2);display:flex;flex-direction:column;gap:var(--px-2)">from table
        <select bind:value={relFromTable} style="background:var(--surface);border:var(--px-1) solid var(--border);border-radius:var(--px-5);padding:var(--px-3) var(--px-6);color:var(--text);font-size:var(--px-11)">
          <option value="">—</option>{#each tables as t (t.name)}<option value={t.name}>{t.name}</option>{/each}
        </select>
      </label>
      <label style="font-size:var(--px-10);color:var(--text2);display:flex;flex-direction:column;gap:var(--px-2)">column
        <select bind:value={relFromCol} style="background:var(--surface);border:var(--px-1) solid var(--border);border-radius:var(--px-5);padding:var(--px-3) var(--px-6);color:var(--text);font-size:var(--px-11)">
          <option value="">—</option>{#each fromCols as c (c)}<option value={c}>{c}</option>{/each}
        </select>
      </label>
      <span style="font-size:var(--px-12);color:var(--muted)">→ (parent)</span>
      <label style="font-size:var(--px-10);color:var(--text2);display:flex;flex-direction:column;gap:var(--px-2)">to table
        <select bind:value={relToTable} style="background:var(--surface);border:var(--px-1) solid var(--border);border-radius:var(--px-5);padding:var(--px-3) var(--px-6);color:var(--text);font-size:var(--px-11)">
          <option value="">—</option>{#each tables as t (t.name)}<option value={t.name}>{t.name}</option>{/each}
        </select>
      </label>
      <label style="font-size:var(--px-10);color:var(--text2);display:flex;flex-direction:column;gap:var(--px-2)">column
        <select bind:value={relToCol} style="background:var(--surface);border:var(--px-1) solid var(--border);border-radius:var(--px-5);padding:var(--px-3) var(--px-6);color:var(--text);font-size:var(--px-11)">
          <option value="">—</option>{#each toCols as c (c)}<option value={c}>{c}</option>{/each}
        </select>
      </label>
      <span onclick={addRelationship} onkeydown={(e) => e.key === 'Enter' && addRelationship()} role="button" tabindex="0" style="font-size:var(--px-11_5);background:var(--primary-solid);color:var(--hex-fff);border-radius:var(--px-6);padding:var(--px-5) var(--px-12);cursor:pointer;font-weight:600">Add</span>
    </div>
  {/if}
  <!-- drop target: tables dragged from the Object Explorer land here (item 1) -->
  <div
    bind:this={paneEl}
    role="application"
    class="er-canvas"
    style="flex:1;position:relative;min-height:0"
    ondragover={(e) => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy' }}
    ondrop={onDrop}
  >
    {#if error}
      <div style="padding:var(--px-16);color:var(--error);font-size:var(--px-12)">{error}</div>
    {:else}
      <SvelteFlow
        bind:nodes
        bind:edges
        bind:viewport
        {nodeTypes}
        {edgeTypes}
        colorMode={ui.theme}
        minZoom={0.15}
        maxZoom={2}
        connectionRadius={40}
        connectionLineType={ConnectionLineType.SmoothStep}
        connectionLineStyle="stroke: var(--primary); stroke-width: 2; stroke-dasharray: 6 4"
        proOptions={{ hideAttribution: true }}
        onnodedragstop={saveLayout}
        deleteKey={['Delete', 'Backspace']}
        onbeforedelete={beforeDelete}
        onnodecontextmenu={({ node, event }) => {
          event.preventDefault()
          nodeMenu = { x: event.clientX, y: event.clientY, id: node.id }
        }}
        onpaneclick={() => (nodeMenu = null)}
        onconnect={onConnect}
        onnodepointerenter={({ node }) => (hl.node = node.id)}
        onnodepointerleave={() => (hl.node = null)}
        onedgepointerenter={({ edge }) => (hl.edge = edge.id)}
        onedgepointerleave={() => (hl.edge = null)}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.4} patternColor="var(--er-grid-dot)" bgColor="var(--bg)" />
        <Controls showLock={false} />
        {#if showMinimap}
          <MiniMap pannable zoomable nodeBorderRadius={6} width={150} height={96} />
        {/if}
        <ErFlowBridge pane={() => paneEl} {fitTick} register={(api) => (flowApi = api)} />
      </SvelteFlow>
      {#if nodeMenu}
        {@const m = nodeMenu}
        <div class="er-menu-backdrop" role="presentation" onmousedown={() => (nodeMenu = null)} oncontextmenu={(e) => { e.preventDefault(); nodeMenu = null }}></div>
        <div class="er-menu" role="menu" tabindex="-1" style="left:{m.x}px;top:{m.y}px" onkeydown={(e) => e.key === 'Escape' && (nodeMenu = null)}>
          <button type="button" role="menuitem" onclick={() => removeFromDiagram([m.id])}>Remove “{m.id}” from diagram</button>
        </div>
      {/if}
      {#if nodes.length === 0}
        <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;color:var(--muted);font-size:var(--px-12_5);text-align:center">
          Drag tables from the Explorer here to build the diagram
        </div>
      {/if}
    {/if}
  </div>
</div>

<style>
  .er-bar {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--px-7);
    padding: var(--px-8) var(--px-14);
    border-bottom: var(--px-1) solid var(--border);
    background: var(--surface);
    flex-wrap: wrap;
  }
  .er-bar-schema {
    font-size: var(--px-13);
    font-weight: 600;
    color: var(--text);
  }
  .er-bar-summary {
    font-size: var(--px-12);
    color: var(--muted);
  }
  .er-bar-find {
    width: var(--px-200);
  }
  .er-bar-row {
    display: flex;
    align-items: center;
    gap: var(--px-10);
    flex-wrap: wrap;
  }
  .er-bar-group {
    display: flex;
    align-items: center;
    gap: var(--px-6);
    flex-wrap: wrap;
  }
  .er-seg {
    display: inline-flex;
    padding: var(--px-2);
    gap: var(--px-2);
    border: var(--px-1) solid var(--border2);
    border-radius: var(--px-7);
    background: var(--panel);
  }
  .er-seg button {
    border: 0;
    background: transparent;
    color: var(--text2);
    font-size: var(--px-11_5);
    padding: var(--px-3) var(--px-9);
    border-radius: var(--px-5);
    cursor: pointer;
  }
  .er-seg button.on {
    background: var(--raised);
    color: var(--text);
    font-weight: 600;
    box-shadow: var(--shadow-xs);
  }
  .er-bar-group :global(.eg-btn[aria-pressed="true"]) {
    color: var(--primary);
    border-color: color-mix(in srgb, var(--primary) 50%, var(--border2));
    background: color-mix(in srgb, var(--primary) 10%, var(--raised));
  }
  .er-save {
    color: var(--success) !important;
    border-color: color-mix(in srgb, var(--success) 45%, var(--border2)) !important;
    font-weight: 600;
  }
  .er-menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: 60;
  }
  .er-menu {
    position: fixed;
    z-index: 61;
    min-width: var(--px-200);
    padding: var(--px-4);
    background: var(--surface);
    border: var(--px-1) solid var(--border2);
    border-radius: var(--px-8);
    box-shadow: var(--shadow-md);
  }
  .er-menu button {
    display: block;
    width: 100%;
    text-align: left;
    padding: var(--px-6) var(--px-10);
    border: 0;
    border-radius: var(--px-5);
    background: transparent;
    color: var(--text);
    font-size: var(--px-12_5);
    cursor: pointer;
  }
  .er-menu button:hover {
    background: var(--hover);
  }
  /* Canvas chrome in the app's palette (xyflow's defaults are a stark white panel
     in dark mode). The variables are read by xyflow's own stylesheet. */
  .er-canvas {
    --xy-controls-button-background-color: var(--raised);
    --xy-controls-button-background-color-hover: var(--hover);
    --xy-controls-button-color: var(--text2);
    --xy-controls-button-color-hover: var(--text);
    --xy-controls-button-border-color: var(--border);
    --xy-controls-box-shadow: var(--shadow-md);
    --xy-minimap-background-color: var(--surface);
    --xy-minimap-mask-background-color: color-mix(in srgb, var(--bg) 62%, transparent);
    --xy-minimap-mask-stroke-color: var(--primary);
    --xy-minimap-mask-stroke-width: 1.5;
    --xy-minimap-node-background-color: color-mix(in srgb, var(--primary) 30%, var(--panel));
    --xy-minimap-node-stroke-color: transparent;
    --xy-connectionline-stroke: var(--primary);
  }
  .er-canvas :global(.svelte-flow__controls) {
    border: var(--px-1) solid var(--border);
    border-radius: var(--px-8);
    overflow: hidden;
  }
  .er-canvas :global(.svelte-flow__controls-button svg) {
    fill: currentColor;
  }
  .er-canvas :global(.svelte-flow__minimap) {
    border: var(--px-1) solid var(--border);
    border-radius: var(--px-8);
    overflow: hidden;
    box-shadow: var(--shadow-md);
  }
</style>
