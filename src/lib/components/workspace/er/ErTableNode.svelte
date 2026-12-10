<script lang="ts">
  // A table card on the ER diagram: a tinted header (name + column count), then one
  // row per column — the primary key first, then the foreign keys, then the rest —
  // with a small PK / FK chip, the name, and the type on the right.
  // Each column has a pair of anchors (target left / source right, id = column name)
  // so relationships can be drawn by hand; the node-level pair (empty id, hidden)
  // stays for the automatic FK lines that do not name a column.
  import { Handle, Position, NodeResizer } from '@xyflow/svelte'
  import { cardRows, ER_CARD, type ErTable } from '$lib/er/mermaid'
  import type { ErHighlight } from '$lib/er/diagram'

  interface Props {
    // SvelteFlow passes the node's `selected` flag + its data to custom nodes.
    data: {
      table: ErTable
      showAll: boolean
      onResizeEnd?: () => void
      onRemove?: () => void
      /** the hovered table / line, shared by the whole diagram */
      hl?: ErHighlight
      /** tables related to each table (either direction) */
      neighbors?: Record<string, string[]>
    }
    selected?: boolean
  }
  let { data, selected = false }: Props = $props()
  const rows = $derived(cardRows(data.table, data.showAll))
  const name = $derived(data.table.name)
  // another table is in focus and this one is not related to it: step back
  const focus = $derived(data.hl?.node ?? null)
  const dim = $derived(focus !== null && focus !== name && !(data.neighbors?.[focus] ?? []).includes(name))
  const related = $derived(focus !== null && focus !== name && !dim)
</script>

<!-- Resize: select a table (single click) → drag any corner/edge to shrink or grow
     it. Only visible while selected. onResizeEnd persists the new size (like layout).
     The node fills whatever box the resizer sets; overflow clips excess rows. -->
<NodeResizer isVisible={selected} minWidth={ER_CARD.minW - 40} minHeight={ER_CARD.header + ER_CARD.row} onResizeEnd={() => data.onResizeEnd?.()} />
<div class="er-node" class:selected class:dim class:related style="min-width:{ER_CARD.minW}px;max-width:{ER_CARD.maxW}px">
  <!-- node-level default handles (empty id) — the automatic FK lines attach here -->
  <Handle type="target" position={Position.Left} style="opacity:0" />
  <Handle type="source" position={Position.Right} style="opacity:0" />
  <!-- full-node drop target (id `__node__`): while a relationship is being dragged,
       xyflow gives it pointer-events (via .connectionindicator), so releasing ANYWHERE
       on this table registers a drop → resolveConnection defaults it to this table's PK.
       When idle it has no pointer-events, so it never blocks node dragging/clicks. -->
  <Handle type="target" position={Position.Left} id="__node__" class="node-drop" isConnectableStart={false} />
  <div class="er-head" style="height:{ER_CARD.header}px">
    <svg class="er-head-icon" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5" fill="none" stroke="currentColor" stroke-width="2" /><path d="M3 9.5h18M9.5 9.5V20" fill="none" stroke="currentColor" stroke-width="2" /></svg>
    <span class="er-head-name" title={name}>{name}</span>
    <span class="er-head-count" title="{data.table.columns.length} columns">{data.table.columns.length}</span>
    {#if data.onRemove}
      <button type="button" class="er-remove nodrag" title="Remove from diagram (Delete) — the table stays in the database" aria-label="Remove {name} from diagram" onclick={(e) => { e.stopPropagation(); data.onRemove?.() }}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2L2 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg>
      </button>
    {/if}
  </div>
  <div>
    {#each rows as c (c.name)}
      <!-- per-column anchors: grab the right (source) dot and drag to another table.
           The PK anchor is emphasized since it's the usual drag origin. -->
      {@const anchorClass = 'col-anchor' + (c.pk ? ' pk-anchor' : '')}
      <div class="er-row" class:key={c.pk} style="height:{ER_CARD.row}px">
        <Handle type="target" position={Position.Left} id={c.name} class={anchorClass} />
        <span class="er-chip" class:pk={c.pk} class:fk={!c.pk && c.fk}>{c.pk ? 'PK' : c.fk ? 'FK' : ''}</span>
        <span class="er-col" title={c.name}>{c.name}</span>
        <span class="er-type mono" title={c.type}>{c.type}</span>
        <Handle type="source" position={Position.Right} id={c.name} class={anchorClass} />
      </div>
    {/each}
  </div>
</div>

<style>
  /* The card: soft border + shadow; a selected table gets an accent ring. */
  .er-node {
    position: relative;
    width: 100%;
    height: 100%;
    background: var(--panel);
    border-radius: var(--px-10);
    overflow: hidden;
    font-family: var(--font-main);
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
    border: var(--px-1) solid var(--border2);
    box-shadow: var(--shadow-sm);
    transition: border-color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease;
  }
  /* another table is in focus and this one is not related to it */
  .er-node.dim {
    opacity: 0.32;
  }
  .er-node.related {
    border-color: color-mix(in srgb, var(--primary) 55%, var(--border2));
  }
  .er-head {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: var(--px-7);
    padding: 0 var(--px-6) 0 var(--px-12);
    background: color-mix(in srgb, var(--primary) 10%, var(--raised));
    border-bottom: var(--px-1) solid var(--border);
  }
  .er-head-icon {
    flex: none;
    color: var(--primary);
  }
  .er-head-name {
    flex: 1;
    min-width: 0;
    font-size: var(--px-13_5);
    font-weight: 600;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .er-head-count {
    flex: none;
    font-size: var(--px-11);
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .er-row {
    box-sizing: border-box;
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--px-6);
    padding: 0 var(--px-12);
    border-bottom: var(--px-1) solid var(--border);
  }
  .er-row:last-child {
    border-bottom-color: transparent;
  }
  .er-chip {
    flex: none;
    width: var(--px-20);
    height: var(--px-14);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--px-3);
    font-size: var(--px-8_5);
    font-weight: 700;
    letter-spacing: 0.02em;
  }
  .er-chip.pk {
    color: var(--sacc-amber);
    background: color-mix(in srgb, var(--sacc-amber) 16%, transparent);
  }
  .er-chip.fk {
    color: var(--sacc-blue);
    background: color-mix(in srgb, var(--sacc-blue) 16%, transparent);
  }
  .er-col {
    flex: 1;
    min-width: 0;
    font-size: var(--px-12_5);
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .er-row.key .er-col {
    font-weight: 600;
  }
  .er-type {
    flex: none;
    max-width: 45%;
    font-size: var(--px-10_5);
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .er-remove {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--px-20);
    height: var(--px-20);
    border: 0;
    border-radius: var(--px-5);
    background: transparent;
    color: var(--muted);
    cursor: pointer;
    opacity: 0;
    transition: opacity 0.12s ease;
  }
  .er-node:hover .er-remove,
  .er-node.selected .er-remove,
  .er-remove:focus-visible {
    opacity: 1;
  }
  .er-remove:hover {
    color: var(--error);
    background: color-mix(in srgb, var(--error) 14%, transparent);
  }
  .er-node:hover {
    border-color: color-mix(in srgb, var(--primary) 45%, var(--border2));
    box-shadow: var(--shadow-md);
  }
  .er-node.selected {
    border-color: var(--primary);
    box-shadow: 0 0 0 var(--px-3) var(--ring-soft), var(--shadow-md);
  }

  /* Per-column anchors — pill-shaped grab zones on each row edge so drawing a
     relationship needs no pixel-hunting. Hidden at rest (a bar on every row of
     every table made the canvas look like a barcode): the drag origins (right
     side) appear when the pointer is on the table, and the drop targets (left
     side) only while a relationship is being drawn. Svelte Flow's Handle DOM is a
     child of this component, so target it via :global. */
  :global(.er-node .col-anchor) {
    width: var(--px-8);
    height: var(--px-14);
    border-radius: var(--px-4);
    background: var(--primary-solid);
    border: var(--px-2) solid var(--panel);
    opacity: 0;
    transition: opacity 0.12s ease;
  }
  :global(.er-node:hover .col-anchor.source) {
    opacity: 0.55;
  }
  :global(.er-node:hover .pk-anchor.source) {
    opacity: 0.9;
  }
  :global(.svelte-flow:has(.svelte-flow__handle.connectingfrom) .er-node .col-anchor.target) {
    opacity: 0.5;
  }
  :global(.er-node .col-anchor:hover),
  :global(.svelte-flow__handle.connectingfrom.col-anchor),
  :global(.svelte-flow__handle.connectingto.col-anchor) {
    opacity: 1;
  }
  /* Full-node drop target — covers the whole node, invisible; xyflow toggles its
     pointer-events only during a connection drag. */
  :global(.er-node .node-drop) {
    left: 0;
    top: 0;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    transform: none;
    border: 0;
    border-radius: var(--px-8);
    background: transparent;
    opacity: 0;
  }
  /* Subtle highlight on the table being dropped onto. */
  :global(.er-node .node-drop.connectingto) {
    background: color-mix(in srgb, var(--primary) 14%, transparent);
    opacity: 1;
  }
</style>
