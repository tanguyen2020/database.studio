<script lang="ts">
  import Icon from '$lib/components/Icon.svelte'
  import { kbd } from '$lib/keys/label'
  import { armCollapse, treeOut } from '$lib/ui/tree-motion'
  import { IS_TAURI } from '$lib/demo'
  import Chevron from '$lib/components/Chevron.svelte'
  // Sidebar "Connections" — port 1:1 từ Database Studio.dc.html dòng 73-130:
  // header CONNECTIONS + toolbar (New/Edit/Sync | NewQuery/ER/DDL/Compare/Filter,
  // gating theo selConn/selRel dòng 4783-4797) + filter box + cây My Databases
  // (category label + group per hệ + connection row, dòng 98-125).
  // Context menu dùng bits-ui (chức năng như connMenu của prototype).
  import { untrack } from 'svelte'
  import * as ContextMenu from '$lib/components/ui/context-menu'
  import { rowAddress, rowDetail, rowTooltip } from '$lib/connections/row-label'
  import SystemIcon from '$lib/components/SystemIcon.svelte'
  import { CATEGORY_ORDER, SYSTEM_ORDER, envMeta } from '$lib/systems'
  import { groupByFolder } from '$lib/connections/grouping'
  import { newDatabaseWizard } from '$lib/stores/newdatabase.svelte'
  import { scriptsWizard } from '$lib/stores/scripts.svelte'
  import { backupWizard } from '$lib/stores/backup.svelte'
  import { supportsBackup } from '$lib/backup/plan'
  import { explorer } from '$lib/stores/explorer.svelte'
  import { connections } from '$lib/stores/connections.svelte'
  import { tabs } from '$lib/stores/tabs.svelte'
  import { duckAttach, duckImport } from '$lib/stores/duckdb.svelte'
  import { toasts } from '$lib/stores/toast.svelte'
  import { ui } from '$lib/stores/ui.svelte'
  import { connTransfer } from '$lib/stores/connTransfer.svelte'
  import type { ProfilePublic } from '$lib/types'
  import ObjectExplorer from '$lib/components/explorer/ObjectExplorer.svelte'
  import { opensWorkspace } from '$lib/stream/workspace-systems'
  import { brandKey, brandMeta, isOpenSearch, withFlavorBrands } from '$lib/brand'

  interface Props {
    /** One sidebar mode: each connection opens in place into its own object tree
     *  (database → schema → tables…), several at a time. */
    unified?: boolean
  }
  let { unified = false }: Props = $props()
  /** The list fills its panel (two-panel layout, or the one sidebar). */
  const fill = $derived(ui.sidebarSplit || unified)

  /** Connections whose tree is open under their row (one sidebar). Not persisted:
   *  the app always starts with every tree closed. */
  let openTrees = $state<Set<string>>(new Set())
  function setTreeOpen(id: string, open: boolean) {
    if (openTrees.has(id) === open) return
    const next = new Set(openTrees)
    if (open) next.add(id)
    else {
      armCollapse()
      next.delete(id)
    }
    openTrees = next
  }
  /** Redis · Kafka · NATS · RabbitMQ open as a tab instead of a tree. */
  const hasTree = (p: ProfilePublic) => !opensWorkspace(p.system)
  async function toggleTree(p: ProfilePublic) {
    // the chevron is the user's explicit choice: selecting the row must not let the
    // auto-open below re-open a tree that was just closed
    lastAutoOpen = `${p.id}:${!!p.connected}`
    connections.selectedId = p.id
    if (!hasTree(p)) {
      void openOrToggle(p)
      return
    }
    if (openTrees.has(p.id)) {
      setTreeOpen(p.id, false)
      return
    }
    setTreeOpen(p.id, true)
    if (!p.connected && !connections.connecting.has(p.id)) await connections.connect(p.id)
  }
  // Picking a connection (click, start screen, Command Palette) or connecting it
  // opens its tree — the one sidebar's equivalent of the Explorer following the
  // selection. Arrow keys only move the highlight; they never open trees.
  let skipAutoOpen = false
  let lastAutoOpen = ''
  let autoOpenedAt: { id: string; at: number } | null = null

  // One sidebar: double-clicking a connection opens or closes its tree (the chevron is
  // a small target). A tree that the first click of this double-click just opened stays
  // open; a connection that is not open yet is connected and opened.
  function rowDoubleClick(p: ProfilePublic) {
    if (!unified || !hasTree(p)) return void openOrToggle(p)
    if (autoOpenedAt && autoOpenedAt.id === p.id && Date.now() - autoOpenedAt.at < 600) {
      autoOpenedAt = null
      return
    }
    void toggleTree(p)
  }
  $effect(() => {
    if (!unified) return
    const id = connections.selectedId
    const live = !!(id && connections.profiles.find((x) => x.id === id)?.connected)
    untrack(() => {
      const key = `${id}:${live}`
      if (key === lastAutoOpen) return
      lastAutoOpen = key
      const prof = id ? connections.profiles.find((x) => x.id === id) : undefined
      if (id && live && !skipAutoOpen && prof && hasTree(prof) && !openTrees.has(id)) {
        setTreeOpen(id, true)
        autoOpenedAt = { id, at: Date.now() }
      }
      skipAutoOpen = false
    })
  })

  // Environment badge colors are theme-aware CSS vars (--env-*-bg/fg in app.css):
  // the generated ENV_GEN hex is dark-only, so map the env key → the var suffix and
  // let light/dark mode pick the readable pair. envMeta() still supplies the label.
  const ENV_VAR: Record<string, string> = { production: 'prod', staging: 'stg', development: 'dev', local: 'local' }
  const envKey = (env: string | null | undefined) => ENV_VAR[env ?? 'development'] ?? 'dev'

  // filter theo name/host/database (placeholder dòng 92)
  const filtered = $derived(
    connections.profiles.filter((p) => {
      const q = connections.filter.toLowerCase()
      return (
        p.name.toLowerCase().includes(q) ||
        p.host.toLowerCase().includes(q) ||
        p.database.toLowerCase().includes(q)
      )
    }),
  )

  interface Group {
    category: string
    showCategory: boolean
    system: string
    /** collapse key — the brand key itself, or `folder:<name>/<brand>` inside a folder */
    key: string
    items: ProfilePublic[]
  }

  /** Engine bands (category → engine) for a list of connections. Used for the
   *  whole list (Group by Type) AND inside every folder (Group by Folder), so the
   *  per-engine grouping never disappears. */
  function engineGroups(list: ProfilePublic[], keyPrefix = ''): Group[] {
    const out: Group[] = []
    let lastCategory = ''
    for (const category of CATEGORY_ORDER) {
      // Flavor brands get their own band right after their engine — ScyllaDB after
      // Cassandra, Valkey after Redis (SPEC-SCYLLADB.md §3.4, SPEC-VALKEY.md §4);
      // `system` holds the brand key.
      for (const system of withFlavorBrands(SYSTEM_ORDER)) {
        const meta = brandMeta(system)
        if (meta.category !== category) continue
        const items = list.filter((p) => brandKey(p) === system)
        if (items.length === 0) continue
        out.push({ category, showCategory: category !== lastCategory, system, key: keyPrefix + system, items })
        lastCategory = category
      }
    }
    return out
  }

  const groups = $derived(engineGroups(filtered))

  let myDbOpen = $state(true)
  let filterOpen = $state(false)
  let filterInput = $state<HTMLInputElement | null>(null)
  let collapsed = $state<Set<string>>(new Set())

  const selConn = $derived(connections.byId(connections.selectedId ?? ''))
  // selRel: dòng 4643 chỉ liệt kê pg/mysql/mssql/clickhouse — mâu thuẫn với tab
  // dispatch dòng 2731 (có mariadb/sqlite) và README; theo dispatch + README.
  const REL_SYSTEMS = ['postgres', 'mysql', 'mariadb', 'mssql', 'clickhouse', 'sqlite', 'oracle', 'duckdb']
  const isRelational = (system: string) => REL_SYSTEMS.includes(system)
  // Engines with a user/privilege system (User Manager entry — §1.1).
  const USER_MGR_SYSTEMS = ['postgres', 'mysql', 'mariadb', 'mssql', 'clickhouse', 'oracle', 'cassandra', 'mongodb', 'rabbitmq', 'elasticsearch']
  const hasUserMgr = (system: string) => USER_MGR_SYSTEMS.includes(system)
  const selRel = $derived(!!selConn && isRelational(selConn.system))
  // View ER / Generate Scripts enable only when a schema/database node (public / dbo /
  // a database) is selected in the Explorer tree AND it belongs to the picked connection.
  const schemaSel = $derived(
    explorer.selectedSchema && selConn && explorer.selectedSchema.base === selConn.id
      ? explorer.selectedSchema
      : null,
  )

  function toggleGroup(system: string) {
    const next = new Set(collapsed)
    if (next.has(system)) next.delete(system)
    else {
      armCollapse()
      next.add(system)
    }
    collapsed = next
  }

  function toggleMyDb() {
    if (myDbOpen) armCollapse()
    myDbOpen = !myDbOpen
  }

  // The desktop app opens with every engine group / folder collapsed, so the list
  // starts as a short overview (engine + count) instead of a long scroll. The
  // browser build keeps them open (demo + e2e); ?collapsedStart=1 opts in there.
  const startCollapsed = IS_TAURI || (typeof location !== 'undefined' && location.search.includes('collapsedStart=1'))
  let startCollapseDone = false
  $effect(() => {
    if (!startCollapsed || startCollapseDone || !connections.loaded) return
    untrack(() => {
      startCollapseDone = true
      collapsed = new Set([
        ...connections.profiles.map((p) => brandKey(p)),
        ...folders.map((f) => `folder:${f.name}`),
        ...folderGroups.flatMap((f) => f.groups.map((g) => g.key)),
      ])
    })
  })

  // A connection picked from somewhere else (start screen, Command Palette, a
  // shortcut) opens its group so the selected row is actually visible.
  $effect(() => {
    const id = connections.selectedId
    if (!id) return
    untrack(() => {
      const p = connections.profiles.find((x) => x.id === id)
      if (!p) return
      myDbOpen = true
      // in folder mode the row sits in an engine band inside a folder — open both
      for (const key of [folderKeyOf(p), groupKeyOf(p)]) {
        if (key && collapsed.has(key)) setGroupCollapsed(key, false)
      }
    })
  })

  function select(p: ProfilePublic) {
    connections.selectedId = p.id
    // Redis · Kafka · NATS · RabbitMQ: the workspace tab IS the view — opened even
    // when the connection is closed, so it can say so (connecting / why it failed / Connect)
    if (opensWorkspace(p.system)) tabs.openStreamWorkspace(p.id)
  }

  async function openOrToggle(p: ProfilePublic) {
    connections.selectedId = p.id
    // workspace engines: open the tab FIRST — it shows the attempt and, if it fails, why
    if (opensWorkspace(p.system)) tabs.openStreamWorkspace(p.id)
    if (!p.connected) await connections.connect(p.id)
    // Redis/NATS: mở workspace chuyên biệt (không phải SQL editor)
    if (connections.byId(p.id)?.connected) {
      // Redis · Kafka · NATS · RabbitMQ: no object tree — open the cluster workspace
      if (opensWorkspace(p.system)) tabs.openStreamWorkspace(p.id)
      // Cassandra: CQL editor (tái dùng SQL editor + result grid, title Untitled CQL)
      else if (p.system === 'cassandra') tabs.openSqlTab({ connectionId: p.id, title: 'Untitled CQL' })
      // MongoDB: collections live in the ObjectExplorer sidebar — do NOT open a tab
      // on connect (double-click a collection to open its documents; a mongosh query
      // console is still available via the context menu / New Query).
      else if (p.system === 'mongodb') { /* explorer shows collections; open per collection */ }
      // Elasticsearch: indices / Stack Management live in the explorer — no tab on connect.
      else if (p.system === 'elasticsearch') { /* explorer shows indices & tools */ }
    }
  }

  function newQueryConsole(p?: ProfilePublic | null) {
    const target = p ?? selConn
    if (!target) return
    connections.selectedId = target.id
    // Bind to the database selected in the ObjectExplorer when it belongs to this
    // connection (so the Query Editor's Database dropdown pre-selects it). An
    // explicit context-menu pick (p) ignores the tree selection.
    tabs.openQueryConsole({ connectionId: target.id, useSelection: !p })
  }

  // New Database (DataGrip-style): open a dialog to enter the name; Create runs
  // CREATE DATABASE on this connection.
  function newDatabase(p: ProfilePublic) {
    newDatabaseWizard.show(p.id, p.system)
  }

  async function testConn(p: ProfilePublic) {
    toasts.show(`Testing "${p.name}"…`, { system: p.system })
    const res = await connections.test({ profile: p, password: null, ssh_password: null })
    if (res.ok) {
      toasts.success(
        `${p.name}: connected · ${res.latency_ms} ms${res.server_version ? ` · ${res.server_version}` : ''}`,
        p.system,
      )
    } else {
      toasts.error(`${p.name}: ${res.error}`, p.system)
    }
  }

  function connString(p: ProfilePublic): string {
    // KHÔNG nhúng password vào connection string
    switch (p.system) {
      case 'postgres':
        return `postgresql://${p.user}@${p.host}:${p.port}/${p.database}`
      case 'mysql':
      case 'mariadb':
        return `mysql://${p.user}@${p.host}:${p.port}/${p.database}`
      case 'mssql':
        return `Server=${p.host},${p.port};Database=${p.database};User Id=${p.user};`
      case 'sqlite':
        return p.sqlite_mode === 'in-memory' ? 'sqlite::memory:' : `sqlite://${p.sqlite_path}`
      case 'duckdb':
        // the path DuckDB itself takes (duckdb CLI / ATTACH)
        return p.sqlite_mode === 'in-memory' || !p.sqlite_path ? ':memory:' : p.sqlite_path
      case 'rabbitmq':
        // Management UI URL on the profile's vhost (that is what host:port point at)
        return `${p.ssl ? 'https' : 'http'}://${p.user ? `${p.user}@` : ''}${p.host}:${p.port}/#/queues/${encodeURIComponent(p.database || '/')}`
      case 'elasticsearch':
        // the REST endpoint (what curl / Kibana's elasticsearch.hosts take)
        return /^https?:\/\//i.test(p.host) ? p.host : `${p.ssl ? 'https' : 'http'}://${p.host}:${p.port}`
      default:
        return `${p.system}://${p.host}:${p.port}`
    }
  }

  async function copyConnString(p: ProfilePublic) {
    await navigator.clipboard.writeText(connString(p))
    toasts.success('Copied connection string (without password)', p.system)
  }

  function toggleFilter() {
    filterOpen = !filterOpen
    if (!filterOpen) connections.filter = ''
    else setTimeout(() => filterInput?.focus(), 0)
  }

  // ---- Section 8: grouping mode + import/export + quick connect ----
  const folders = $derived(groupByFolder(filtered, SYSTEM_ORDER))
  // Group by Folder: each folder still lists its connections under engine bands
  const folderGroups = $derived(
    folders.map((f) => ({ name: f.name, count: f.items.length, groups: engineGroups(f.items, `folder:${f.name}/`) })),
  )

  // ---- toolbar Refresh -------------------------------------------------------
  // "Refresh" means: really reopen the connection. A long-lived session can be
  // holding an old catalog snapshot (and its cached tree), so re-reading the
  // saved profiles is not enough — disconnect, connect again, drop the cached
  // introspection, then ask the Explorer to re-read the tree from the server.
  let resyncing = $state(false)
  /** id being refreshed — the row shows it, so a context-menu Refresh is visible too */
  let refreshingId = $state<string | null>(null)

  async function refreshConnection(target?: ProfilePublic) {
    const c = target ?? selConn
    if (!c || resyncing) return
    resyncing = true
    refreshingId = c.id
    try {
      // Read the state BEFORE re-listing: reopening is about the session the user
      // has open right now, and load() replaces the profile objects.
      const wasConnected = !!c.connected
      // a peer (or another window) may have edited the saved profiles
      await connections.load()
      if (!wasConnected || !connections.byId(c.id)) {
        // nothing to reopen — the list itself is now up to date
        return
      }
      const ok = await connections.reconnect(c.id) // backend: disconnect + connect
      explorer.invalidate(c.id) // cached schemas/tables belong to the old session
      if (ok) {
        explorer.bumpReload(c.id) // Explorer re-reads the tree over the new connection
        toasts.show(`${c.name}: reconnected`, { system: c.system })
      }
    } finally {
      resyncing = false
      refreshingId = null
    }
  }

  function quickConnect() {
    ui.pickerQuick = true
    ui.pickerOpen = true
  }

  // ---- keyboard: navigate + act on the Connections list ---------------------
  // Ctrl/Cmd+Shift+B focuses the list, then ↑/↓ move, Home/End jump, Enter opens
  // (connects), F2 edits, Delete removes, ←/→ collapse/expand the group. The
  // handler sits on the LIST container so it works whether focus is on the
  // container itself or on a row (keydown bubbles), and selection never depends
  // on a row element still being mounted.
  let listEl = $state<HTMLDivElement | null>(null)

  const visibleProfiles = $derived.by(() => {
    const out: ProfilePublic[] = []
    if (!myDbOpen) return out
    if (ui.connGroupMode === 'folder') {
      for (const f of folderGroups) {
        if (collapsed.has(`folder:${f.name}`)) continue
        for (const g of f.groups) if (!collapsed.has(g.key)) out.push(...g.items)
      }
    } else {
      for (const g of groups) if (!collapsed.has(g.key)) out.push(...g.items)
    }
    return out
  })

  /** Folder a connection sits in (Group by Folder only). */
  function folderKeyOf(p: ProfilePublic): string {
    if (ui.connGroupMode !== 'folder') return ''
    const f = folders.find((x) => x.items.some((i) => i.id === p.id))
    return f ? `folder:${f.name}` : ''
  }

  /** The engine band a connection sits in — inside its folder in folder mode. */
  function groupKeyOf(p: ProfilePublic): string {
    if (ui.connGroupMode === 'folder') {
      const f = folderKeyOf(p)
      return f ? `${f}/${brandKey(p)}` : ''
    }
    return brandKey(p)
  }

  function revealSelected() {
    const id = connections.selectedId
    if (!id || !listEl) return
    const row = listEl.querySelector<HTMLElement>(`[data-conn-id="${CSS.escape(id)}"]`)
    row?.scrollIntoView({ block: 'nearest' })
  }

  function moveSelection(delta: number) {
    const list = visibleProfiles
    if (list.length === 0) return
    const cur = list.findIndex((p) => p.id === connections.selectedId)
    const next = cur < 0 ? (delta > 0 ? 0 : list.length - 1) : Math.min(list.length - 1, Math.max(0, cur + delta))
    skipAutoOpen = true
    connections.selectedId = list[next].id
    revealSelected()
  }

  function selectEdge(last: boolean) {
    const list = visibleProfiles
    if (list.length === 0) return
    skipAutoOpen = true
    connections.selectedId = list[last ? list.length - 1 : 0].id
    revealSelected()
  }

  function setGroupCollapsed(key: string, isCollapsed: boolean) {
    if (!key) return
    const next = new Set(collapsed)
    if (isCollapsed) {
      if (!next.has(key)) armCollapse()
      next.add(key)
    }
    else next.delete(key)
    collapsed = next
  }

  function onListKeydown(e: KeyboardEvent) {
    // A row's own Enter handler runs first and marks the event handled.
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
    // keys typed inside an open tree belong to that tree
    if ((e.target as Element | null)?.closest?.('[data-conn-tree]')) return
    const p = selConn
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        moveSelection(1)
        break
      case 'ArrowUp':
        e.preventDefault()
        moveSelection(-1)
        break
      case 'Home':
        e.preventDefault()
        selectEdge(false)
        break
      case 'End':
        e.preventDefault()
        selectEdge(true)
        break
      case 'Enter':
        if (!p) return
        e.preventDefault()
        void openOrToggle(p)
        break
      case 'F2':
        if (!p || p.ephemeral) return
        e.preventDefault()
        ui.formProfile = { ...p }
        break
      case 'Delete':
        if (!p) return
        e.preventDefault()
        if (p.ephemeral) void connections.remove(p.id)
        else ui.deleteTarget = p
        break
      case 'ArrowLeft':
        if (!p) return
        e.preventDefault()
        // one sidebar: the first ← closes the connection's tree, the next its group
        if (unified && openTrees.has(p.id)) setTreeOpen(p.id, false)
        else setGroupCollapsed(groupKeyOf(p), true)
        break
      case 'ArrowRight':
        if (!p) return
        e.preventDefault()
        if (unified && !collapsed.has(groupKeyOf(p)) && !openTrees.has(p.id)) void toggleTree(p)
        else setGroupCollapsed(groupKeyOf(p), false)
        break
    }
  }

  function focusList() {
    myDbOpen = true
    if (!connections.selectedId && visibleProfiles.length) connections.selectedId = visibleProfiles[0].id
    listEl?.focus()
    revealSelected()
  }

  // Shortcut signals from App.svelte (Ctrl/Cmd+Shift+E / +K / +O).
  $effect(() => {
    if (!ui.connFocusTick) return
    untrack(() => focusList())
  })
  $effect(() => {
    if (!ui.connFilterTick) return
    untrack(() => {
      filterOpen = true
      setTimeout(() => filterInput?.focus(), 0)
    })
  })
  $effect(() => {
    if (!ui.connToggleTick) return
    untrack(() => {
      const p = selConn
      if (!p) {
        toasts.show('Pick a connection first')
        return
      }
      if (p.connected) void connections.disconnect(p.id)
      else void openOrToggle(p)
    })
  })
  // the row's Refresh: spins from the click until the tree has been re-read (and at
  // least a moment, so a fast local server does not make the click look ignored)
  let rowRefreshClicked = $state<Record<string, boolean>>({})
  const treeBusy = (id: string) => !!rowRefreshClicked[id] || !!explorer.treeRefreshing[id]
  function rowRefresh(p: ProfilePublic) {
    if (treeBusy(p.id)) return
    connections.selectedId = p.id
    setTreeOpen(p.id, true)
    rowRefreshClicked[p.id] = true
    setTimeout(() => delete rowRefreshClicked[p.id], 700)
    explorer.bumpReload(p.id)
  }

  // the text after a connection's name: status first, else only what the name doesn't say
  function rowSub(p: ProfilePublic): { text: string | null; tone: string } {
    if (refreshingId === p.id) return { text: 'Refreshing…', tone: 'var(--primary)' }
    if (connections.connecting.has(p.id)) return { text: 'Connecting…', tone: 'var(--primary)' }
    if (connections.connectErrors[p.id] && !p.connected) return { text: `Couldn't connect · ${rowAddress(p)}`, tone: 'var(--error)' }
    return { text: rowDetail(p, connections.profiles), tone: 'var(--muted)' }
  }
</script>

<!-- connection row — dùng chung cho cả 2 chế độ nhóm (theo hệ / theo folder) -->
{#snippet connRow(p: ProfilePublic)}
  <ContextMenu.Root>
    <ContextMenu.Trigger>
      <!-- connection row — dòng 116-124. Hover/selected qua class (tránh bẫy
           inline-background nuốt :hover). -->
      <div
        out:treeOut|global
        class="conn-row"
        class:selected={connections.selectedId === p.id}
        data-conn-id={p.id}
        aria-expanded={unified && hasTree(p) ? openTrees.has(p.id) : undefined}
        onclick={() => select(p)}
        ondblclick={() => rowDoubleClick(p)}
        onkeydown={(e) => {
          // Mark handled so the list-level handler doesn't open it twice.
          if (e.key === 'Enter') {
            e.preventDefault()
            void openOrToggle(p)
          }
        }}
        role="button"
        tabindex="0"
        style="display:flex;align-items:center;gap:var(--px-7);padding:var(--px-4) var(--px-6) var(--px-4) var(--px-4);border-radius:var(--px-6);cursor:pointer;position:relative;margin-bottom:var(--px-1)"
      >
        {#if unified && hasTree(p)}
          <span
            class="conn-chev"
            onclick={(e) => {
              e.stopPropagation()
              void toggleTree(p)
            }}
            ondblclick={(e) => e.stopPropagation()}
            aria-hidden="true"
            title="{openTrees.has(p.id) ? 'Collapse' : 'Expand'} — or double-click the connection, or press {openTrees.has(p.id) ? '←' : '→'}"
          ><Chevron open={openTrees.has(p.id)} size={12} /></span>
        {/if}
        {#if refreshingId === p.id}
          <span class="conn-refresh-glyph spinning" style="display:inline-flex;flex:none;color:var(--primary);font-size:var(--px-11)" title="Refreshing — reconnecting and reloading the tree"><Icon name="refresh" size={12} /></span>
        {:else if connections.connecting.has(p.id)}
          <span class="conn-connecting" role="img" aria-label="Connecting" title="Connecting…"></span>
        {:else if connections.connectErrors[p.id] && !p.connected}
          <span class="conn-dot err" role="img" aria-label="Connection failed" title="Not connected — {connections.connectErrors[p.id]}"></span>
        {:else}
          <span class="conn-dot" class:on={p.connected} class:off={!p.connected} role="img" aria-label={p.connected ? 'Connected' : 'Disconnected'} title={p.connected ? `Connected · ${p.latency_ms ?? '–'} ms` : 'Disconnected'}></span>
        {/if}
        <div class="conn-text" style="flex:1;min-width:0;overflow:hidden;display:flex;align-items:baseline;gap:var(--px-8)" aria-busy={refreshingId === p.id} title={rowTooltip(p, brandMeta(brandKey(p)).label)}>
          <span class="conn-name" style="flex:0 0 auto;max-width:100%;font-weight:500;font-size:var(--px-13);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{p.name}</span>
          {#if rowSub(p).text}
            <span class="mono conn-sub" style="flex:0 1 auto;min-width:0;font-size:var(--px-11);color:{rowSub(p).tone};white-space:nowrap;overflow:hidden;text-overflow:ellipsis" data-conn-sub>{rowSub(p).text}</span>
          {/if}
        </div>
        {#if p.ephemeral}
          <span style="flex:none;margin-right:var(--px-6);font-size:var(--px-8_5);font-weight:700;letter-spacing:.04em;padding:var(--px-1) var(--px-5);border-radius:var(--px-4);background:var(--panel);color:var(--muted);border:var(--px-1) solid var(--border)" title="One-off · not saved">1×</span>
        {/if}
        {#if unified && p.connected && hasTree(p)}
          <span class="conn-acts" aria-hidden="true">
            {#if p.system !== 'rabbitmq'}
              <span
                class="conn-act"
                onclick={(e) => {
                  e.stopPropagation()
                  newQueryConsole(p)
                }}
                ondblclick={(e) => e.stopPropagation()}
                onkeydown={(e) => {
                  if (e.key === 'Enter') {
                    e.stopPropagation()
                    newQueryConsole(p)
                  }
                }}
                role="button"
                tabindex="-1"
                aria-label="New query"
                title="New query"
              ><Icon name="query" size={12} /></span>
            {/if}
            <span
              class="conn-act"
              class:busy={treeBusy(p.id)}
              onclick={(e) => {
                e.stopPropagation()
                rowRefresh(p)
              }}
              ondblclick={(e) => e.stopPropagation()}
              onkeydown={(e) => {
                if (e.key === 'Enter') {
                  e.stopPropagation()
                  rowRefresh(p)
                }
              }}
              role="button"
              tabindex="-1"
              aria-label="Refresh tree"
              aria-busy={treeBusy(p.id)}
              title={treeBusy(p.id) ? 'Refreshing…' : 'Refresh — read the tree again'}
            ><span class="conn-act-glyph" class:spinning={treeBusy(p.id)}><Icon name="refresh" size={12} /></span></span>
          </span>
        {/if}
        <span style="flex:none;margin-right:var(--px-7);font-size:var(--px-8_5);font-weight:700;letter-spacing:.04em;padding:var(--px-1) var(--px-5);border-radius:var(--px-4);background:var(--env-{envKey(p.env)}-bg);color:var(--env-{envKey(p.env)}-fg)">{envMeta(p.env).label}</span>
      </div>
    </ContextMenu.Trigger>
    <ContextMenu.Content class="w-56">
      {#if p.system === 'elasticsearch'}
        <ContextMenu.Item onclick={() => { connections.selectedId = p.id; tabs.openEsConsole(p.id) }}>Dev Tools Console</ContextMenu.Item>
        <ContextMenu.Item onclick={() => { connections.selectedId = p.id; tabs.openEsQuery(p.id) }}>New {isOpenSearch(p) ? 'PPL' : 'ES|QL'} Query</ContextMenu.Item>
        <ContextMenu.Item onclick={() => newQueryConsole(p)}>New SQL Query</ContextMenu.Item>
        <ContextMenu.Item onclick={() => { connections.selectedId = p.id; tabs.openEsCluster(p.id) }}>Cluster Overview</ContextMenu.Item>
      {:else if p.system !== 'rabbitmq'}
        <ContextMenu.Item onclick={() => newQueryConsole(p)}>New Query Console</ContextMenu.Item>
      {/if}
      {#if p.system === 'duckdb' && p.connected}
        <ContextMenu.Item onclick={() => { connections.selectedId = p.id; tabs.openDuckHome(p.id) }}>DuckDB Overview</ContextMenu.Item>
        {#if p.sqlite_mode !== 'read-only'}
          <ContextMenu.Item onclick={() => { connections.selectedId = p.id; duckImport.show(p.id) }}>Import File…</ContextMenu.Item>
        {/if}
        <ContextMenu.Item onclick={() => { connections.selectedId = p.id; duckAttach.show(p.id, () => { explorer.invalidate(p.id); void explorer.loadDatabases(p.id, true) }) }}>Attach Database…</ContextMenu.Item>
        <ContextMenu.Item onclick={() => { connections.selectedId = p.id; tabs.openDuckHome(p.id, 'extensions') }}>Extensions</ContextMenu.Item>
        <ContextMenu.Item onclick={() => { connections.selectedId = p.id; tabs.openDuckHome(p.id, 'settings') }}>Settings</ContextMenu.Item>
      {/if}
      {#if (isRelational(p.system) && p.system !== 'sqlite' && p.system !== 'duckdb') || p.system === 'mongodb'}
        <ContextMenu.Item onclick={() => newDatabase(p)}>New Database…</ContextMenu.Item>
      {/if}
      {#if p.connected}
        <ContextMenu.Item onclick={() => connections.disconnect(p.id)}>Disconnect</ContextMenu.Item>
      {:else}
        <ContextMenu.Item onclick={() => openOrToggle(p)}>Open Connection</ContextMenu.Item>
      {/if}
      <ContextMenu.Separator />
      {#if !p.ephemeral}
        <ContextMenu.Item onclick={() => (ui.formProfile = { ...p })}>Edit Connection…</ContextMenu.Item>
        <ContextMenu.Item onclick={() => connections.duplicate(p.id)}>Duplicate</ContextMenu.Item>
      {/if}
      <ContextMenu.Item onclick={() => testConn(p)}>Test Connection</ContextMenu.Item>
      <ContextMenu.Item onclick={() => copyConnString(p)}>Copy Connection String</ContextMenu.Item>
      {#if !p.ephemeral}
        <ContextMenu.Item onclick={() => connTransfer.openExport([p.id])}>Export Connection…</ContextMenu.Item>
      {/if}
      {#if isRelational(p.system)}
        <ContextMenu.Separator />
        <ContextMenu.Item onclick={() => tabs.openSchemaCompare(p.id)}>Compare Schemas…</ContextMenu.Item>
      {/if}
      {#if hasUserMgr(p.system)}
        <ContextMenu.Item onclick={() => { connections.selectedId = p.id; tabs.openUserManager(p.id) }}>Users &amp; Privileges…</ContextMenu.Item>
      {/if}
      {#if supportsBackup(p.system)}
        <ContextMenu.Item onclick={() => backupWizard.show(p.id, p.system)}>Backup &amp; Restore…</ContextMenu.Item>
      {/if}
      <ContextMenu.Separator />
      {#if p.ephemeral}
        <ContextMenu.Item class="text-error data-highlighted:text-error" onclick={() => connections.remove(p.id)}>
          Close (one-off)
        </ContextMenu.Item>
      {:else}
        <ContextMenu.Item onclick={() => refreshConnection(p)}>Refresh</ContextMenu.Item>
        <ContextMenu.Separator />
        <ContextMenu.Item class="text-error data-highlighted:text-error" onclick={() => (ui.deleteTarget = p)}>
          Delete Connection
        </ContextMenu.Item>
      {/if}
    </ContextMenu.Content>
  </ContextMenu.Root>
  {#if unified && hasTree(p) && openTrees.has(p.id)}
    <div class="conn-tree" data-conn-tree={p.id}>
      <ObjectExplorer connId={p.id} embedded />
    </div>
  {/if}
{/snippet}

<div
  style={fill
    ? 'flex:1;min-height:0;display:flex;flex-direction:column'
    : 'flex:none;border-bottom:var(--px-1) solid var(--border)'}
>
  <!-- header — dòng 74-76 -->
  <div
    style={fill
      ? 'flex:none;display:flex;align-items:center;gap:var(--px-8);padding:var(--px-9) var(--px-12) var(--px-5)'
      : 'padding:var(--px-9) var(--px-12) var(--px-5)'}
  >
    <span
      style="font-size:var(--px-10_5);font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)"
      title={kbd('Ctrl+Shift+B focus list · ↑/↓ move · Enter open · F2 edit · Delete remove · ←/→ collapse/expand\nCtrl+Shift+N new · Ctrl+Shift+K filter · Ctrl+Shift+O connect/disconnect')}
    >Connections</span>
  </div>

  <!-- toolbar — dòng 77-87 -->
  <div style="flex:none;display:flex;align-items:center;gap:var(--px-1);padding:0 var(--px-8) var(--px-7);color:var(--text2)">
    <span class="tbtn" onclick={() => (ui.pickerOpen = true)} onkeydown={(e) => e.key === 'Enter' && (ui.pickerOpen = true)} role="button" tabindex="0" title={kbd('New connection (Ctrl+Shift+N)')} style="cursor:pointer">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
    </span>
    <span class="tbtn" onclick={() => selConn && (ui.formProfile = { ...selConn })} onkeydown={(e) => e.key === 'Enter' && selConn && (ui.formProfile = { ...selConn })} role="button" tabindex="0" title="Properties / Edit connection" aria-disabled={!(selConn)} style="cursor:{selConn ? 'pointer' : 'not-allowed'};opacity:{selConn ? 1 : 0.35}">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M5 19l2-2"></path></svg>
    </span>
    <span
      class="tbtn"
      onclick={() => refreshConnection()}
      onkeydown={(e) => e.key === 'Enter' && refreshConnection()}
      role="button"
      tabindex="0"
      aria-label="Refresh connection"
      aria-busy={resyncing}
      title={selConn?.connected
        ? `Refresh ${selConn.name} — disconnect, connect again, then reload its tree`
        : 'Refresh — re-read the saved connections (select a connected one to reconnect it)'}
      style="cursor:{selConn && !resyncing ? 'pointer' : 'not-allowed'};opacity:{selConn ? (resyncing ? 0.5 : 1) : 0.35}"
    >
      <span class="conn-refresh-glyph" class:spinning={resyncing} style="display:inline-flex">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 6.1"></path><path d="M20 4v5h-5"></path></svg>
      </span>
    </span>
    <span style="width:var(--px-1);height:var(--px-16);background:var(--border);margin:0 var(--px-3)"></span>
    <span class="tbtn" onclick={() => selRel && newQueryConsole()} onkeydown={(e) => e.key === 'Enter' && selRel && newQueryConsole()} role="button" tabindex="0" title="New query console" aria-disabled={!(selRel)} style="cursor:{selRel ? 'pointer' : 'not-allowed'};opacity:{selRel ? 1 : 0.35}">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="9" cy="5" rx="6.5" ry="2.3"></ellipse><path d="M2.5 5v9c0 1.3 2.9 2.3 6.5 2.3"></path><path d="M2.5 9.5c0 1.3 2.9 2.3 6.5 2.3"></path><line x1="18" y1="14" x2="18" y2="21"></line><line x1="14.5" y1="17.5" x2="21.5" y2="17.5"></line></svg>
    </span>
    <span class="tbtn" onclick={() => schemaSel && tabs.openErDiagram(schemaSel.connId, schemaSel.schema)} onkeydown={(e) => e.key === 'Enter' && schemaSel && tabs.openErDiagram(schemaSel.connId, schemaSel.schema)} role="button" tabindex="0" title={schemaSel ? `View ER diagram of ${schemaSel.schema}` : 'View ER diagram (select a database or schema first)'} aria-disabled={!(schemaSel)} style="cursor:{schemaSel ? 'pointer' : 'not-allowed'};opacity:{schemaSel ? 1 : 0.35}">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="3" y="3.5" width="7.5" height="6.5" rx="1"></rect><rect x="13.5" y="3.5" width="7.5" height="6.5" rx="1"></rect><rect x="8" y="14" width="8" height="6.5" rx="1"></rect><path d="M10.5 6.7h3M12 10v4" stroke-linecap="round"></path></svg>
    </span>
    <span class="tbtn" onclick={() => schemaSel && scriptsWizard.show(schemaSel.connId, schemaSel.schema)} onkeydown={(e) => e.key === 'Enter' && schemaSel && scriptsWizard.show(schemaSel.connId, schemaSel.schema)} role="button" tabindex="0" aria-disabled={!schemaSel} title={schemaSel ? `Generate scripts for ${schemaSel.schema}` : 'Generate scripts (select a database or schema first)'} style="width:auto;cursor:{schemaSel ? 'pointer' : 'not-allowed'};opacity:{schemaSel ? 1 : 0.35};font-size:var(--px-10);font-weight:700;letter-spacing:.03em;padding:0 var(--px-6)">DDL</span>
    <span class="tbtn" onclick={() => selRel && tabs.openSchemaCompare(selConn?.id ?? null)} onkeydown={(e) => e.key === 'Enter' && selRel && tabs.openSchemaCompare(selConn?.id ?? null)} role="button" tabindex="0" title="Compare schemas" aria-disabled={!(selRel)} style="cursor:{selRel ? 'pointer' : 'not-allowed'};opacity:{selRel ? 1 : 0.35}">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h13l-3-3M5 8l3 3"></path><path d="M19 16H6l3 3M19 16l-3-3"></path></svg>
    </span>
    <span class="tbtn" onclick={() => connTransfer.openImport()} onkeydown={(e) => e.key === 'Enter' && connTransfer.openImport()} role="button" tabindex="0" aria-label="Import connections" title="Import connections — from a file exported by Database Studio" style="cursor:pointer">
      <Icon name="download" size={15} />
    </span>
    <span class="tbtn" onclick={() => connTransfer.openExport()} onkeydown={(e) => e.key === 'Enter' && connTransfer.openExport()} role="button" tabindex="0" aria-label="Export connections" title="Export connections — to move them to another computer or share them, passwords included if you want" style="cursor:pointer">
      <Icon name="upload" size={15} />
    </span>
    <span class="tbtn" onclick={toggleFilter} onkeydown={(e) => e.key === 'Enter' && toggleFilter()} role="button" tabindex="0" title={kbd('Filter connections (Ctrl+Shift+K)')} style="cursor:pointer;background:{filterOpen ? 'var(--hover)' : 'transparent'}">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h18l-7 8v6l-4 2v-8z"></path></svg>
    </span>
  </div>

  <!-- filter box — dòng 88-96 -->
  {#if filterOpen}
    <div class="cl-search-row">
      <label class="ds-search cl-search">
        <Icon name="search" size={13} />
        <input
          bind:this={filterInput}
          bind:value={connections.filter}
          placeholder="Search connections"
          aria-label="Search connections by name, host or database"
          spellcheck="false"
          onkeydown={(e) => e.key === 'Escape' && toggleFilter()}
        />
        {#if connections.filter}
          <button type="button" class="ds-search-clear" onclick={() => { connections.filter = ''; filterInput?.focus() }} aria-label="Clear the search" title="Clear the search"><Icon name="close" size={11} /></button>
        {/if}
      </label>
    </div>
  {/if}

  <!-- cây connections — dòng 97-130. tabindex=-1 + role=tree: the list can take
       keyboard focus (Ctrl/Cmd+Shift+B) and owns the ↑/↓/Enter/F2/Delete keys. -->
  <div
    bind:this={listEl}
    tabindex="-1"
    role="tree"
    aria-label="Connections"
    onkeydown={onListKeydown}
    class:cl-wide={unified}
    style="padding:0 var(--px-6) var(--px-8);{fill
      ? 'flex:1;min-height:0'
      : `height:${ui.connListHeight}px`};overflow:auto;outline:none"
  >
    <ContextMenu.Root>
      <ContextMenu.Trigger>
        <div class="hoverable" onclick={toggleMyDb} onkeydown={(e) => e.key === 'Enter' && toggleMyDb()} role="button" tabindex="0" style="display:flex;align-items:center;gap:var(--px-7);padding:var(--px-5) var(--px-6);border-radius:var(--px-6);cursor:pointer">
          <span class="mono" style="width:var(--px-16);text-align:center;font-size:var(--px-16);color:var(--text2)"><Chevron open={myDbOpen} size={12} /></span>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path></svg>
          <span style="font-size:var(--px-11_5);font-weight:700">My Databases</span>
          <span class="mono" style="margin-left:auto;font-size:var(--px-10);color:var(--muted)">{connections.profiles.length}</span>
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Content class="w-56">
        <ContextMenu.Item onclick={() => ui.setConnGroupMode('type')}>
          {ui.connGroupMode === 'type' ? '✓ ' : ''}Group by Type
        </ContextMenu.Item>
        <ContextMenu.Item onclick={() => ui.setConnGroupMode('folder')}>
          {ui.connGroupMode === 'folder' ? '✓ ' : ''}Group by Folder
        </ContextMenu.Item>
        <ContextMenu.Separator />
        <ContextMenu.Item onclick={quickConnect}>Quick Connect…</ContextMenu.Item>
        <ContextMenu.Separator />
        <ContextMenu.Item onclick={() => connTransfer.openImport()}>Import Connections…</ContextMenu.Item>
        <ContextMenu.Item onclick={() => connTransfer.openExport()}>Export Connections…</ContextMenu.Item>
      </ContextMenu.Content>
    </ContextMenu.Root>
    {#if myDbOpen}
      <div style="padding-left:var(--px-11)">
        {#if ui.connGroupMode === 'folder'}
          <!-- nhóm theo folder (group field) — Section 8 -->
          {#each folderGroups as folder (folder.name)}
            <div out:treeOut|global class="hoverable" onclick={() => toggleGroup(`folder:${folder.name}`)} onkeydown={(e) => e.key === 'Enter' && toggleGroup(`folder:${folder.name}`)} role="button" tabindex="0" style="display:flex;align-items:center;gap:var(--px-7);padding:var(--px-8) var(--px-8) var(--px-4) var(--px-4);cursor:pointer">
              <span class="mono" style="width:var(--px-16);text-align:center;font-size:var(--px-16);color:var(--text2)"><Chevron open={!collapsed.has(`folder:${folder.name}`)} size={12} /></span>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path></svg>
              <span style="font-size:var(--px-10);font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--muted)">{folder.name}</span>
              <span class="mono" style="margin-left:auto;font-size:var(--px-10);color:var(--muted)">{folder.count}</span>
            </div>
            {#if !collapsed.has(`folder:${folder.name}`)}
              <div style="padding-left:var(--px-11)" data-folder={folder.name}>
                {@render engineBands(folder.groups)}
              </div>
            {/if}
          {/each}
        {:else}
          <!-- nhóm theo hệ (prototype-faithful) — mặc định -->
          {@render engineBands(groups)}
        {/if}

        {#if connections.loaded && groups.length === 0}
          <div style="padding:var(--px-12) var(--px-12);font-size:var(--px-12);color:var(--muted);text-align:center">
            {connections.filter ? 'No connections match the filter' : 'No connections yet.'}
            {#if !connections.filter}
              <div onclick={() => (ui.pickerOpen = true)} onkeydown={(e) => e.key === 'Enter' && (ui.pickerOpen = true)} role="button" tabindex="0" style="margin-top:var(--px-8);color:var(--primary);cursor:pointer">+ Add first connection</div>
            {/if}
          </div>
        {/if}
      </div>
    {/if}
  </div>
</div>


{#snippet engineBands(list: Group[])}
  {#each list as group (group.key)}
      {#if group.showCategory}
        <!-- outermost level (RELATIONAL / DOCUMENT / CACHE / STREAMING): a small
             caption + a hairline rule so it reads as a section divider, staying
             quieter than the engine band below it (category > engine > row). -->
        <div class="cat-head" out:treeOut|global><span>{group.category}</span><span class="cat-rule"></span></div>
      {/if}
      <!-- engine band: own background + a left bar in the engine's brand colour
           + a bold label + a count pill, so each engine group is unmistakable. -->
      <div
        out:treeOut|global
        class="grp-head"
        class:collapsed={collapsed.has(group.key)}
        onclick={() => toggleGroup(group.key)}
        onkeydown={(e) => e.key === 'Enter' && toggleGroup(group.key)}
        role="button"
        tabindex="0"
        aria-expanded={!collapsed.has(group.key)}
        style="box-shadow:inset var(--px-3) 0 0 {brandMeta(group.system).accent}"
      >
        <span class="mono grp-chev"><Chevron open={!(collapsed.has(group.key))} size={12} /></span>
        <span style="display:flex;align-items:center;flex:none"><SystemIcon system={group.system} size={16} /></span>
        <span class="grp-label">{brandMeta(group.system).label}</span>
        <span class="mono grp-count">{group.items.length}</span>
      </div>
      {#if !collapsed.has(group.key)}
        {#each group.items as p (p.id)}
          {@render connRow(p)}
        {/each}
      {/if}
    {/each}
{/snippet}

<style>
  /* nút toolbar 26×24 radius 5 (dòng 78) */
  .tbtn {
    width: var(--px-26);
    height: var(--px-24);
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--px-5);
  }
  .conn-refresh-glyph.spinning,
  .conn-act-glyph.spinning {
    animation: conn-refresh-spin 900ms linear infinite;
  }
  @keyframes conn-refresh-spin {
    to {
      transform: rotate(360deg);
    }
  }
  /* connecting: a small spinning ring in place of the status dot */
  .conn-connecting {
    width: var(--px-10);
    height: var(--px-10);
    flex: none;
    box-sizing: border-box;
    border-radius: 50%;
    border: var(--px-2) solid color-mix(in srgb, var(--primary) 25%, transparent);
    border-top-color: var(--primary);
    animation: conn-refresh-spin 800ms linear infinite;
  }
  .tbtn:hover,
  .hoverable:hover {
    background: var(--hover);
  }
  /* connection row: hover + selected use a primary (blue) tint so they read
     clearly over the softened sidebar in BOTH themes (--hover alone was lighter
     than the light-mode sidebar → nearly invisible). Selected is a stronger tint
     + a left accent bar + a bolder name, so it's unmistakable vs. a mere hover. */
  .conn-chev {
    width: var(--px-22);
    flex: none;
    align-self: stretch;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin: calc(var(--px-4) * -1) calc(var(--px-3) * -1) calc(var(--px-4) * -1) calc(var(--px-4) * -1);
    cursor: pointer;
    color: var(--text2);
    border-radius: var(--px-4);
  }
  .conn-chev:hover {
    color: var(--text);
    background: color-mix(in srgb, var(--primary) 14%, transparent);
  }
  .conn-acts {
    flex: none;
    display: inline-flex;
    gap: var(--px-2);
    opacity: 0;
    transition: opacity 0.12s;
  }
  .conn-row:hover .conn-acts,
  .conn-row.selected .conn-acts,
  .conn-row:focus-within .conn-acts {
    opacity: 1;
  }
  .conn-act {
    width: var(--px-20);
    height: var(--px-20);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--px-5);
    color: var(--muted);
  }
  .conn-row .conn-acts:has(.busy) {
    opacity: 1;
  }
  .conn-act.busy {
    color: var(--primary);
    background: color-mix(in srgb, var(--primary) 16%, transparent);
    cursor: default;
  }
  .conn-act-glyph {
    display: inline-flex;
  }
  .conn-act:hover {
    color: var(--text);
    background: color-mix(in srgb, var(--primary) 16%, transparent);
  }
  .conn-tree {
    margin: 0 0 var(--px-4) var(--px-10);
  }
  .conn-row:hover {
    background: color-mix(in srgb, var(--text) 5%, transparent);
  }
  .conn-row.selected {
    background: color-mix(in srgb, var(--text) 8%, transparent);
  }
  .conn-row.selected:hover {
    background: color-mix(in srgb, var(--text) 11%, transparent);
  }
  .conn-row.selected .conn-name {
    color: var(--text);
    font-weight: 600;
  }
  .cl-search-row {
    flex: none;
    padding: 0 var(--px-10) var(--px-8);
  }
  .cl-search {
    display: flex;
    width: 100%;
  }
  /* one sidebar: every row is as wide as the widest name, so nothing is cut;
     the list scrolls sideways instead of ending a name with "…" */
  .cl-wide :global(.conn-row),
  .cl-wide :global([data-embedded-tree] [role='treeitem']) {
    width: max-content;
    min-width: 100%;
    box-sizing: border-box;
  }
  .cl-wide :global(.conn-text) {
    flex: 1 0 auto !important;
  }
  .cl-wide :global(.conn-name),
  .cl-wide :global(.conn-sub),
  .cl-wide :global([data-embedded-tree] [role='treeitem'] span) {
    overflow: visible !important;
    text-overflow: clip !important;
  }
  /* Category caption (RELATIONAL / DOCUMENT / …) — the quiet outer level. */
  .cat-head {
    display: flex;
    align-items: center;
    gap: var(--px-8);
    padding: var(--px-10) var(--px-10) var(--px-4) var(--px-8);
    font-size: var(--px-10);
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .cat-rule {
    flex: 1;
    height: var(--px-1);
    background: var(--border);
  }
  /* Engine band (POSTGRESQL / MYSQL / …) — reads as a header, not as a row: own
     background, hairline top/bottom, and a left bar in the engine's brand colour
     (set inline from SYS_GEN). Label is --text, not --muted: at this small uppercase
     size the muted grey was barely readable on the light sidebar. */
  .grp-head {
    display: flex;
    align-items: center;
    gap: var(--px-7);
    padding: var(--px-6) var(--px-8) var(--px-6) var(--px-8);
    margin: var(--px-4) 0 var(--px-2) 0;
    cursor: pointer;
    border-radius: var(--px-7);
    background: color-mix(in srgb, var(--text) 4%, transparent);
  }
  .grp-head:hover {
    background: color-mix(in srgb, var(--primary) 9%, transparent);
  }
  .grp-head:focus-visible {
    outline: var(--px-2) solid var(--primary);
    outline-offset: calc(-1 * var(--px-2));
  }
  .grp-chev {
    width: var(--px-14);
    text-align: center;
    font-size: var(--px-13);
    color: var(--text2);
  }
  .grp-label {
    font-size: var(--px-12_5);
    font-weight: 600;
    color: var(--text);
  }
  /* count as a pill — a bare number next to the label read as part of it */
  .grp-count {
    margin-left: auto;
    min-width: var(--px-18);
    text-align: center;
    font-size: var(--px-10_5);
    font-weight: 600;
    color: var(--muted);
    background: transparent;
    border: none;
    border-radius: var(--px-10);
    padding: 0 var(--px-6);
  }
</style>
