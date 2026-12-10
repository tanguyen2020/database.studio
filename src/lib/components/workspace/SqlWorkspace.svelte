<script lang="ts">
  import Icon from '$lib/components/Icon.svelte'
  import { kbd } from '$lib/keys/label'
  // SQL editor workspace for one tab: toolbar (connection dropdown + Run/Cancel)
  // + the Monaco editor + resizable split + result panel. Run is selection-aware (F5),
  // Ctrl+Enter runs the statement at the cursor.
  import SqlEditor from '$lib/components/editor/SqlEditor.svelte'
  import SqliteFileHeader from './SqliteFileHeader.svelte'
  import ResultPanel from '$lib/components/results/ResultPanel.svelte'
  import type { EditTarget } from '$lib/components/results/ResultGrid.svelte'
  import { editableSource, matchResultColumns, supportsResultEditing } from '$lib/sql/editable-result'
  import SystemBadge from '$lib/components/SystemBadge.svelte'
  import SystemIcon from '$lib/components/SystemIcon.svelte'
  import { brandKey, brandMeta, isScylla } from '$lib/brand'
  import { filterConnections, connectionWhere } from '$lib/connections/switch-filter'
  import SearchSelect from '$lib/components/SearchSelect.svelte'
  import { systemMeta } from '$lib/systems'
  import { connections } from '$lib/stores/connections.svelte'
  import { results } from '$lib/stores/results.svelte'
  import { tabs } from '$lib/stores/tabs.svelte'
  import { settings } from '$lib/stores/settings.svelte'
  import { toasts } from '$lib/stores/toast.svelte'
  import { ui } from '$lib/stores/ui.svelte'
  import { explorer } from '$lib/stores/explorer.svelte'
  import { snippets } from '$lib/stores/snippets.svelte'
  import * as ipc from '$lib/ipc'
  import { IS_TAURI } from '$lib/demo'
  import { formatSql } from '$lib/sql/format'
  import { expectsColumnHere } from '$lib/sql/column-context'
  import { mapErrorToDocument } from '$lib/sql/errors'
  import { lintSql, schemaLints, toCmDiagnostics } from '$lib/sql/lint-client'
  import { splitStatements, statementAtOffset, offsetToLineCol } from '$lib/sql/statements'
  import { parseTableRefs, resolveRef } from '$lib/sql/aliases'
  import { parseMongoCollection, isCollectionPrefix, isMethodContext, isOperatorContext } from '$lib/mongo/complete'
  import { MONGO_METHODS, MONGO_OPERATORS } from '$lib/mongo/functions'
  import { dangerousStatements, type DangerStmt } from '$lib/sql/danger'
  import { quoteIfReserved } from '$lib/sql/reserved'
  import { escapeSchemaKey } from '$lib/sql/completion-schema'
  import type { FunctionInfo } from '$lib/types'
  import { autofocus } from '$lib/actions/autofocus'
  import type { TabState } from '$lib/types'
  import type { Diagnostic } from '@codemirror/lint'
  import type { Completion, CompletionSource } from '@codemirror/autocomplete'
  import type { SQLNamespace } from '@codemirror/lang-sql'
  import { untrack } from 'svelte'

  interface Props {
    tab: TabState
  }

  let { tab }: Props = $props()

  let editor = $state<SqlEditor | null>(null)
  let connDropOpen = $state(false)
  // Switch connection menu: searchable (rule) and never taller than the window
  let connQuery = $state('')
  let connActive = $state(0)
  let connTrigger = $state<HTMLDivElement>()
  let connListEl = $state<HTMLDivElement>()
  let connMaxH = $state(420)
  const connMatches = $derived(filterConnections(connections.profiles, connQuery))
  function openConnDrop() {
    if (connDropOpen) {
      connDropOpen = false
      return
    }
    const r = connTrigger?.getBoundingClientRect()
    // room below the trigger, minus the gap and a margin from the window edge
    connMaxH = Math.max(160, Math.min(520, window.innerHeight - (r ? r.bottom : 0) - 20))
    connQuery = ''
    connActive = Math.max(0, connections.profiles.findIndex((p) => p.id === tab.connectionId))
    connDropOpen = true
  }
  function pickConn(id: string) {
    tabs.setConnection(tab.id, id)
    connDropOpen = false
  }
  function connKey(e: KeyboardEvent) {
    const n = connMatches.length
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (n) connActive = Math.min(connActive + 1, n - 1)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (n) connActive = Math.max(connActive - 1, 0)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const p = connMatches[connActive] ?? connMatches[0]
      if (p) pickConn(p.id)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      connDropOpen = false
    } else return
    e.stopPropagation()
  }
  $effect(() => {
    if (connActive > connMatches.length - 1) connActive = Math.max(0, connMatches.length - 1)
  })
  $effect(() => {
    const i = connActive
    if (connDropOpen && connListEl) (connListEl.children[i] as HTMLElement | undefined)?.scrollIntoView?.({ block: 'nearest' })
  })
  const exec = $derived(results.get(tab.id))
  // Result panel visibility: a freshly opened Query tab shows NO result panel —
  // the editor fills the pane until a statement or Explain runs (which sets exec/
  // explain + calls ui.showResultPanel). The user's Ctrl+J / X toggle still hides
  // it afterwards. `exec`/`explain` are per-tab, so switching tabs is independent.
  const profile = $derived(connections.byId(tab.connectionId))
  const isOrphan = $derived(tab.systemType === 'orphan' || (!!tab.connectionId && !profile))
  // Editor dialect/highlighting only: a ScyllaDB server gets CQL + ScyllaDB's own
  // words (BYPASS CACHE, USING TIMEOUT…). Everything else keeps tab.systemType.
  const editorSystem = $derived(tab.systemType === 'cassandra' && isScylla(profile) ? 'scylladb' : tab.systemType)
  const disconnected = $derived(!!profile && !profile.connected)
  // Why it is closed. Set when a run failed on a dead socket (results.noteConnectionLost)
  // or when an Open Connection failed — so the banner explains itself instead of
  // just saying "Disconnected" after a query that used to work.
  const lostReasonText = $derived(profile ? connections.connectErrors[profile.id] : undefined)
  const reconnecting = $derived(!!profile && connections.connecting.has(profile.id))
  async function reconnectNow() {
    if (!profile || reconnecting) return
    const ok = await connections.reconnect(profile.id)
    if (ok) toasts.success(`"${profile.name}" reconnected`, profile.system)
  }

  // ---- database dropdown (AUDIT-5 items 1 + 10) --------------------------------
  // Query editor shows the active connection AND lets you pick a database within
  // it. For PG/MSSQL databases come from list_databases; for MySQL/MariaDB/CH a
  // "database" is a schema (list_schemas). Selecting one that differs from the
  // connection's own DB attaches an internal sub-connection at run time, so the
  // connection dropdown keeps showing the base profile.
  let dbList = $state<string[]>([])
  // Database options for the picker. Merge three sources so a connection with a
  // single database (or a transient introspection race at mount) never leaves the
  // dropdown empty: (1) the eager list loaded below, (2) whatever the Explorer tree
  // already introspected for this connection — same backend call, so the picker
  // matches the tree even if the eager load failed — and (3) the connected database
  // itself, which must always be selectable.
  const dbOptions = $derived.by(() => {
    const names: string[] = []
    const add = (n?: string | null) => {
      const v = (n ?? '').trim()
      if (v && !names.includes(v)) names.push(v)
    }
    dbList.forEach(add)
    const c = profile ? explorer.cache[profile.id] : undefined
    if (c) {
      if (['mysql', 'mariadb', 'clickhouse'].includes(tab.systemType)) (c.schemas ?? []).forEach((s) => add(s.name))
      else (c.databases ?? []).forEach((d) => add(d.name))
    }
    add(currentDb)
    add(profile?.database)
    return names.map((d) => ({ value: d, label: d }))
  })
  const supportsDbSwitch = $derived(
    // DuckDB: the opened file's database + every ATTACHed one (USE on the tab's connection).
    !isOrphan && ['postgres', 'mysql', 'mariadb', 'mssql', 'clickhouse', 'duckdb'].includes(tab.systemType),
  )
  // MongoDB also picks a database — but the chosen DB is passed to mongo_exec via
  // runOpts.database (NOT a sub-connection attach like relational), so it's kept
  // separate from supportsDbSwitch. With many Mongo databases, this dropdown makes
  // the tab reflect (and switch to) the right one.
  const supportsMongoDb = $derived(!isOrphan && tab.systemType === 'mongodb')
  const showDbPicker = $derived(supportsDbSwitch || supportsMongoDb)
  const currentDb = $derived(((tab.state.database as string) || profile?.database || '').trim())

  // ---- schema dropdown ---------------------------------------------------------
  // Postgres/MSSQL split one database into multiple schemas; picking one scopes
  // autocomplete (and, for Postgres, the run-time search_path) to that schema.
  // Systems where a "database" already IS a schema (MySQL/MariaDB/ClickHouse) or
  // that have no schemas (SQLite) don't show this dropdown.
  const supportsSchemaSwitch = $derived(!isOrphan && ['postgres', 'mssql', 'oracle', 'duckdb'].includes(tab.systemType))
  const selectedSchema = $derived(((tab.state.schema as string) || '').trim())

  $effect(() => {
    const p = profile
    if (!p?.connected || !showDbPicker) return
    untrack(() => void loadDbList(p.id, p.system))
  })

  async function loadDbList(connId: string, system: string) {
    try {
      if (system === 'postgres' || system === 'mssql' || system === 'mongodb' || system === 'duckdb') {
        // PG/MSSQL/MongoDB: real databases via list_databases.
        dbList = (await ipc.listDatabases(connId)).map((d) => d.name)
      } else {
        // MySQL/MariaDB/ClickHouse: a schema IS a database.
        dbList = (await ipc.listSchemas(connId)).map((s) => s.name)
      }
    } catch {
      dbList = []
    }
  }

  let dbPickerKey = $state(0)
  // After a pick in the Database / Schema dropdown the next thing is typing SQL:
  // hand the caret back to the editor (once the dropdown has closed).
  function focusEditorSoon() {
    requestAnimationFrame(() => editor?.focus())
  }

  function pickDatabase(db: string) {
    focusEditorSoon()
    if (db === currentDb) return
    // Switching database reopens this tab's connection, which rolls back an open
    // transaction on the server. Make the user finish it first — otherwise the
    // badge stays and a later Commit "succeeds" on a fresh session, committing nothing.
    if (runConnId && results.inTransaction(runConnId)) {
      toasts.error('This tab has an open transaction — Commit or Roll back before switching database.')
      dbPickerKey++
      return
    }
    tab.state.database = db
    tab.state.schema = '' // the new database has its own schemas — reset the pick
    tabs.schedulePersist()
  }

  function pickSchema(s: string) {
    focusEditorSoon()
    tab.state.schema = s
    tabs.schedulePersist()
  }

  /** QueryEditor executes ONLY against an open connection. If the underlying
   *  connection was disconnected, block with a clear "reopen" message instead of
   *  silently (re)opening a per-tab connection — the user must Open Connection
   *  again first. Returns false (and toasts) when it's not safe to run. */
  function ensureConnected(): boolean {
    if (isOrphan) {
      toasts.error('This tab has no connection — reassign it first.')
      return false
    }
    if (!profile?.connected) {
      toasts.error(`Connection "${profile?.name ?? ''}" is closed. Please open the connection again.`)
      return false
    }
    return true
  }

  /** Session setup statement for this tab's connection: the picked schema becomes
   *  the search path (PG / DuckDB). No pick → RESET, so clearing the pick really
   *  goes back to the server default. Other engines → none. */
  function sessionInit(): string | null {
    if (tab.systemType === 'postgres')
      return selectedSchema ? `SET search_path TO "${selectedSchema.replace(/"/g, '""')}", public` : 'RESET search_path'
    if (tab.systemType === 'duckdb')
      return selectedSchema
        ? `SET search_path = '"${selectedSchema.replace(/"/g, '""').replace(/'/g, "''")}",main'`
        : 'RESET search_path'
    return null
  }

  /** Effective connection to run against: the base connection, or an attached
   *  sub-connection when the tab points at a different database. */
  async function resolveRunConn(): Promise<string | null> {
    if (!tab.connectionId) return null
    // Item 6: each Query Editor tab runs on its OWN dedicated connection so a hung
    // query here can't block other tabs or the Explorer. Pass the tab's chosen
    // database (empty → the connection's own DB); the backend opens/reuses a
    // per-tab connection keyed by tab id.
    const db = supportsDbSwitch && currentDb && currentDb !== (profile?.database ?? '') ? currentDb : ''
    try {
      // Schema pick → session setup. The backend applies it only when it changes
      // (and again after a reconnect), so a Run costs one round trip, not two.
      // MSSQL has no session default-schema SET, so this is PG/DuckDB only.
      return await ipc.openTabConnection(tab.connectionId, tab.id, db, sessionInit())
    } catch (e) {
      // Do NOT fall back to the base connection: it points at the profile's own
      // database / default schema, not the one picked in the toolbar — a DELETE
      // meant for "staging" would run on the base database instead.
      toasts.error(`Cannot open a connection for this tab, so nothing was run: ${e}`)
      return null
    }
  }

  // Connection ID the last result was run against — grid edits (apply_grid_changes)
  // must target the same database, not always the base connection.
  let runConnId = $state<string | null>(null)

  // Per-statement consistency (Cassandra only). Seeded from tab.state, persisted
  // back on change; passed to results.run so cql_exec overrides the default.
  // svelte-ignore state_referenced_locally
  let cqlConsistency = $state<string>((tab.state.consistency as string) || 'LOCAL_QUORUM')
  $effect(() => {
    if (tab.systemType === 'cassandra') tab.state.consistency = cqlConsistency
  })
  const runOpts = () =>
    tab.systemType === 'cassandra'
      ? { consistency: cqlConsistency }
      : tab.systemType === 'mongodb'
        ? { database: (tab.state.database as string) || undefined }
        : undefined

  // ---- destructive-statement guard --------------------------------------------
  // A DELETE with no WHERE clause, or a TRUNCATE, wipes a whole table. Before
  // running one we pop an in-app confirm. Applies to relational SQL dialects.
  const RELATIONAL = ['postgres', 'mysql', 'mariadb', 'mssql', 'sqlite', 'clickhouse', 'oracle', 'duckdb']
  let dangerPrompt = $state<{ items: DangerStmt[]; resolve: (ok: boolean) => void } | null>(null)

  /** Resolve true if it's safe to run, false if the user cancels. Only prompts
   *  for relational systems when the batch contains a destructive statement. */
  function confirmDangerous(statements: { sql: string }[]): Promise<boolean> {
    if (!RELATIONAL.includes(tab.systemType)) return Promise.resolve(true)
    const items = dangerousStatements(statements, tab.systemType)
    if (items.length === 0) return Promise.resolve(true)
    return new Promise<boolean>((resolve) => {
      dangerPrompt = { items, resolve }
    })
  }

  function answerDanger(ok: boolean) {
    dangerPrompt?.resolve(ok)
    dangerPrompt = null
  }

  // initial buffer from persisted tab state (component remounts per tab via {#key})
  // svelte-ignore state_referenced_locally
  const initialQuery = (tab.state.query as string) ?? ''
  let savedQuery = initialQuery

  // ---- autocomplete schema (phase-2 §1): suggest tables of the ACTIVE database.
  // When a database is picked in the toolbar dropdown, introspect a sub-connection
  // attached to that database so completions reflect ITS tables — not the base
  // connection's own DB. `acConnId` is that connection id (base id when no switch).
  // untrack: loadSchemas() ghi explorer.cache đồng bộ (conn()/track()) → nếu để
  // trong vùng track của effect sẽ read+write cùng $state → effect_update_depth.
  let acConnId = $state<string | null>(null)
  $effect(() => {
    const p = profile
    const db = currentDb
    const switchable = supportsDbSwitch
    const picked = selectedSchema // re-run the loader when the schema pick changes
    if (!p?.connected) {
      acConnId = null
      return
    }
    untrack(() => {
      void (async () => {
        let cid = p.id
        if (switchable && db && db !== (p.database ?? '')) {
          try {
            cid = await ipc.attachDatabase(p.id, db)
          } catch {
            cid = p.id
          }
        }
        acConnId = cid
        await explorer.loadSchemas(cid)
        const schemas = explorer.cache[cid]?.schemas ?? []
        // Load the tables the completion needs: the default schema, plus — for
        // MySQL/MariaDB/ClickHouse where a "database" IS a schema — the picked one,
        // plus the schema chosen in the Schema dropdown (PG/MSSQL) so its tables
        // surface in autocomplete.
        const targets = new Set<string>()
        const def = schemas.find((s) => s.is_default) ?? schemas[0]
        if (def) targets.add(def.name)
        if (db && schemas.some((s) => s.name === db)) targets.add(db)
        if (picked && schemas.some((s) => s.name === picked)) targets.add(picked)
        for (const name of targets) await explorer.loadSchemaChildren(cid, name)
      })()
    })
  })

  // A completion for one table/column identifier. Reserved words (and non-bare
  // names) get a quoted `apply` so autocomplete inserts e.g. `order` / "order" /
  // [order] — otherwise the query/JOIN would be a syntax error — while the label
  // stays plain so prefix matching still works.
  // A completion for one table/column identifier. `detail` is shown right-aligned
  // and greyed so suggestions read explicitly — the schema/database for a table,
  // the data type for a column (like DataGrip's completion list).
  function identOption(name: string, type: 'type' | 'property', detail?: string): Completion {
    const q = quoteIfReserved(tab.systemType, name)
    // Boost schema identifiers above lang-sql's keyword completions so the popup
    // highlights (and Tab/Enter insert) the real table/column — columns rank
    // highest since they only surface in a column context (after a table/alias).
    // Must clear the matcher's -100 "not a full match" penalty (a prefix-matched
    // column would otherwise lose to an exact-match keyword like `or`).
    const boost = type === 'property' ? 200 : 150
    const base: Completion = { label: name, type, boost, ...(detail ? { detail } : {}) }
    return q === name ? base : { ...base, apply: q }
  }

  /** Nested { schema: { table: {self, children:[cols]} } } for lang-sql completion,
   *  with reserved identifiers quoted on insert (see identOption). Table entries
   *  show their schema/database and columns show their data type in the list. */
  const completionSchema = $derived.by((): SQLNamespace | undefined => {
    const cid = acConnId
    if (!cid) return undefined
    const cache = explorer.cache[cid]
    if (!cache) return undefined
    const ns: Record<string, SQLNamespace> = {}
    for (const [schemaName, sc] of Object.entries(cache.bySchema)) {
      const tables: Record<string, SQLNamespace> = {}
      for (const t of sc.tables ?? []) {
        const cols = sc.tableDetails[t.name]?.columns ?? []
        tables[t.name] = {
          self: identOption(t.name, 'type', schemaName),
          children: cols.map((c) => identOption(c.name, 'property', c.data_type)),
        }
      }
      // Escape dots in the KEY only — a database named `crm.ismart.edu.vn`
      // would otherwise be split into a fake nested path by lang-sql and never
      // suggest its tables (defaultSchema stays raw; see completion-schema.ts).
      ns[escapeSchemaKey(schemaName)] = tables
    }
    return Object.keys(ns).length > 0 ? ns : undefined
  })

  // The database's own default schema (public / dbo) from introspection.
  const dbDefaultSchema = $derived.by(() => {
    const cid = acConnId
    if (!cid) return undefined
    const schemas = explorer.cache[cid]?.schemas ?? []
    // Schema-as-database engines (MySQL/MariaDB/ClickHouse): the database you PICKED
    // is the default schema for completion — anchor to it directly rather than the
    // server's is_default flag. That flag (SCHEMA_NAME = DATABASE()) can fail to
    // resolve to the selected DB (e.g. it decodes false → falls back to schemas[0],
    // the first database alphabetically), which left the selected DB's tables
    // suggestable only as `db.table`, never unqualified — the reported "no suggest".
    if (
      ['mysql', 'mariadb', 'clickhouse'].includes(tab.systemType) &&
      currentDb &&
      schemas.some((s) => s.name === currentDb)
    ) {
      return currentDb
    }
    return (schemas.find((s) => s.is_default) ?? schemas[0])?.name
  })

  // Schema anchor for autocomplete (which schema counts as "current", so its tables
  // insert unqualified). Postgres honours the picked schema (search_path makes the
  // unqualified name valid); MSSQL keeps the DB default so a picked non-default schema
  // still inserts qualified (schema.table) — correct, since MSSQL can't switch the
  // session default schema. Non-schema systems fall through to the DB default.
  const defaultSchema = $derived.by(() => {
    if ((tab.systemType !== 'postgres' && tab.systemType !== 'duckdb') || !selectedSchema) return dbDefaultSchema
    // The pick must exist on the connection the completion introspects. A schema
    // carried over from another database (tab bound from the tree, then the attach
    // fell back to the base connection) would otherwise become the anchor, and
    // lang-sql hoists NO tables for an unknown schema — unqualified names then
    // suggest nothing at all.
    const cid = acConnId
    const schemas = cid ? explorer.cache[cid]?.schemas : undefined
    if (schemas && !schemas.some((s) => s.name === selectedSchema)) return dbDefaultSchema
    return selectedSchema
  })

  // ---- editable query results ----------------------------------------------------
  // A result can be edited in the grid when it is a plain SELECT from one table and
  // carries that table's primary key (sql/editable-result). Checked for the result
  // tab on screen: parse the statement, then read the table's columns on the
  // connection the statement ran on (right database / search_path). Anything else
  // stays read-only and the result toolbar says why. $state.raw: `result` is kept
  // by identity, to tell which result tab a verdict belongs to.
  let resultEdit = $state.raw<{ result: object; target?: EditTarget; reason?: string } | null>(null)
  let editCheckGen = 0

  /** Schema an unqualified table resolves to — used only to READ its columns. The
   *  change itself stays unqualified and runs on the same session as the SELECT. */
  function introspectSchema(): string | null {
    switch (tab.systemType) {
      case 'sqlite':
        return 'main'
      case 'mysql':
      case 'mariadb':
      case 'clickhouse':
        return currentDb || dbDefaultSchema || profile?.database || null
      case 'postgres':
        return selectedSchema || dbDefaultSchema || 'public'
      case 'duckdb':
        return selectedSchema || dbDefaultSchema || 'main'
      case 'mssql':
        return dbDefaultSchema || 'dbo'
      default:
        return dbDefaultSchema || null
    }
  }

  async function checkResultEditable(gen: number, subIndex: number, sql: string, result: { cols: [string, string][] }, cid: string) {
    const system = tab.systemType
    const fail = (reason: string) => {
      if (gen === editCheckGen) resultEdit = { result, reason }
    }
    const src = editableSource(sql, system)
    if (!src.ok) return fail(src.reason)
    const schema = src.source.schema ?? introspectSchema()
    if (!schema) return fail('The schema of the table is not known, so this result cannot be edited.')
    let cols: { name: string; is_pk: boolean }[]
    try {
      cols = await ipc.listColumns(cid, schema, src.source.table)
    } catch (e) {
      return fail(`The table could not be read (${e}), so this result cannot be edited.`)
    }
    if (gen !== editCheckGen) return
    const m = matchResultColumns(
      result.cols.map((c) => c[0]),
      cols,
      system,
    )
    if (!m.ok) return fail(m.reason)
    resultEdit = {
      result,
      target: {
        connId: cid,
        system,
        schema: src.source.schema,
        table: src.source.table,
        pkCols: m.pkCols,
        onApplied: () => void results.rereadResult(tab.id, subIndex),
      },
    }
  }

  $effect(() => {
    const e = exec
    const idx = e?.activeSub ?? -1
    const sub = e && idx >= 0 ? e.subResults[idx] : undefined
    const result = sub?.kind === 'rows' ? sub.result : undefined
    const sql = sub?.statement.sql
    const cid = e?.connId
    const gen = ++editCheckGen
    if (!e || e.running || !result || !sql || !cid || !supportsResultEditing(tab.systemType)) {
      resultEdit = null
      return
    }
    untrack(() => void checkResultEditable(gen, idx, sql, result, cid))
  })

  const shownResult = $derived(exec && exec.activeSub >= 0 ? exec.subResults[exec.activeSub]?.result : undefined)
  const resultEditTarget = $derived(resultEdit && resultEdit.result === shownResult ? resultEdit.target : undefined)
  const resultReadOnly = $derived(resultEdit && resultEdit.result === shownResult ? resultEdit.reason : undefined)

  // ---- server function catalog (list_functions) --------------------------------
  // The live server's full function list (PG/SQLite/ClickHouse: built-ins +
  // extensions; MySQL/MSSQL: user functions) — merged in the editor with static
  // built-ins + curated signatures so autocomplete isn't limited to ~11 names.
  // Cached per connection+schema; only relational engines (Mongo uses its own).
  let dynFns = $state<FunctionInfo[]>([])
  let dynFnsKey = ''
  $effect(() => {
    const cid = acConnId
    const sys = tab.systemType
    const schema = dbDefaultSchema ?? ''
    if (!cid || !RELATIONAL.includes(sys)) {
      dynFns = []
      dynFnsKey = ''
      return
    }
    const key = `${cid}::${schema}`
    if (key === dynFnsKey) return
    dynFnsKey = key
    untrack(() => {
      ipc
        .listFunctions(cid, schema)
        .then((fns) => {
          // guard against a stale response after the connection/schema changed
          if (`${acConnId}::${dbDefaultSchema ?? ''}` === key) dynFns = fns
        })
        .catch(() => {})
    })
  })

  // Schema dropdown options (PG/MSSQL): every schema in the active database.
  const schemaOptions = $derived.by(() => {
    const cid = acConnId
    if (!cid) return [] as { value: string; label: string }[]
    return (explorer.cache[cid]?.schemas ?? []).map((s) => ({ value: s.name, label: s.name }))
  })

  const knownTables = $derived.by(() => {
    const cid = acConnId
    if (!cid) return []
    const cache = explorer.cache[cid]
    if (!cache) return []
    return Object.values(cache.bySchema).flatMap((sc) => (sc.tables ?? []).map((t) => t.name))
  })

  /** Find the schema that owns `table` (prefer the default), searching loaded
   *  table lists in the completion connection's cache. */
  function schemaOfTable(cid: string, table: string): string | undefined {
    const cache = explorer.cache[cid]
    if (!cache) return undefined
    const t = table.toLowerCase()
    const def = defaultSchema
    if (def && cache.bySchema[def]?.tables?.some((x) => x.name.toLowerCase() === t)) return def
    for (const [name, sc] of Object.entries(cache.bySchema)) {
      if (sc.tables?.some((x) => x.name.toLowerCase() === t)) return name
    }
    return def
  }

  /** Cached columns of a table, or `null` after kicking off a lazy load. The built-in
   *  schema completion can't fetch on demand, so column sources load here and the
   *  popup refreshes on the next keystroke. */
  function colsOf(cid: string, schema: string, table: string): { name: string; data_type: string }[] | null {
    const cols = explorer.cache[cid]?.bySchema[schema]?.tableDetails[table]?.columns
    if (!cols) {
      // Kick off the load and re-open the popup once it lands. The completion
      // source must stay synchronous (a Promise leaves the popup pending, so
      // Tab/Enter can't accept), so the columns of a server that answers in
      // hundreds of ms would otherwise only show after the NEXT keystroke.
      // Refresh only when columns actually arrived: a table that yields none
      // (permission error, dropped table) must not retrigger the same lookup.
      void explorer.loadTableDetail(cid, schema, table).then(() => {
        if (explorer.cache[cid]?.bySchema[schema]?.tableDetails[table]?.columns?.length) {
          editor?.refreshCompletion()
        }
      })
      return null
    }
    return cols
  }

  // Column completion. Two cases, both resolved against the current statement's
  // FROM/JOIN clauses (which `parseTableRefs` finds even when they sit AFTER the
  // cursor, e.g. `SELECT ▮ FROM users`). Columns load on demand; the source stays
  // SYNCHRONOUS (returns cached columns now, else kicks off the load + returns null —
  // a Promise would leave the popup pending so Tab/Enter couldn't accept).
  const columnSource: CompletionSource = (ctx) => {
    const cid = acConnId
    if (!cid) return null
    const doc = ctx.state.doc.toString()
    const stmt = statementAtOffset(doc, ctx.pos, tab.systemType)
    const refs = parseTableRefs(stmt?.sql ?? doc)

    // Case 1 — after `alias.` / `table.` → that one table's columns.
    const dotted = ctx.matchBefore(/[a-zA-Z_][\w$]*\.[\w$]*$/)
    if (dotted) {
      const dot = dotted.text.lastIndexOf('.')
      const ref = resolveRef(refs, dotted.text.slice(0, dot))
      if (!ref) return null
      const schema = ref.schema ?? schemaOfTable(cid, ref.table)
      if (!schema) return null
      const cols = colsOf(cid, schema, ref.table)
      if (!cols || cols.length === 0) return null
      return {
        from: dotted.from + dot + 1,
        options: cols.map((c) => ({ ...identOption(c.name, 'property'), detail: c.data_type })),
        validFor: /^[\w$]*$/,
      }
    }

    // Case 2 — a bare identifier (no qualifier) → columns of EVERY table referenced
    // by the statement (SELECT/WHERE/ORDER BY, and UPDATE … SET / INSERT INTO, whose
    // target parseTableRefs also reads — the way DataGrip does). Only fires once the
    // statement references at least one table.
    if (refs.length === 0) return null
    const word = ctx.matchBefore(/[\w$]*$/)
    if (!word) return null
    if (word.from === word.to && !ctx.explicit) {
      // nothing typed: only offer where a column is the only sensible next token
      // (right after WHERE / SET / AND / ON / ORDER BY / a comma…)
      const before = ctx.state.sliceDoc(Math.max(0, ctx.pos - 60), ctx.pos)
      if (!expectsColumnHere(before)) return null
    }
    // don't fire right after a dot (handled by case 1) or a digit-only token
    if (word.from > 0 && ctx.state.sliceDoc(word.from - 1, word.from) === '.') return null
    const seen = new Set<string>()
    const options: Completion[] = []
    let anyLoaded = false
    for (const r of refs) {
      const schema = r.schema ?? schemaOfTable(cid, r.table)
      if (!schema) continue
      const cols = colsOf(cid, schema, r.table)
      if (!cols) continue
      anyLoaded = true
      const qualifier = r.alias ?? r.table
      for (const c of cols) {
        const key = `${qualifier}.${c.name}`
        if (seen.has(key)) continue
        seen.add(key)
        options.push({
          ...identOption(c.name, 'property'),
          // when several tables are in play, show which one each column belongs to
          detail: refs.length > 1 ? `${qualifier} · ${c.data_type}` : c.data_type,
        })
      }
    }
    if (!anyLoaded || options.length === 0) return null
    return { from: word.from, options, validFor: /^[\w$]*$/ }
  }

  // MongoDB autocomplete (mongosh `db.<coll>.<method>({field:…})`): suggest
  // collection names right after `db.`, and the referenced collection's sampled
  // fields elsewhere. Collections/fields load lazily from the Explorer cache (same
  // pattern as columnSource — return null after kicking off a load; the popup
  // refreshes on the next keystroke). Bound to the tab's database (currentDb).
  const mongoCompletionSource: CompletionSource = (ctx) => {
    // --- static vocab (no connection needed) --------------------------------
    // Method access `db.<coll>.` → collection methods (find/aggregate/updateOne…).
    const method = ctx.matchBefore(/\bdb\.[A-Za-z_$][\w$]*\.[\w$]*$/)
    if (method && isMethodContext(method.text)) {
      return {
        from: method.from + method.text.lastIndexOf('.') + 1,
        options: MONGO_METHODS.map((m) => ({ label: m.name, type: 'method', detail: m.signature, info: m.detail })),
        validFor: /^[\w$]*$/,
      }
    }
    // Operator token `$…` → query/update/aggregation operators ($gt/$set/$match…).
    const op = ctx.matchBefore(/\$[\w]*$/)
    if (op && isOperatorContext(op.text)) {
      return {
        from: op.from,
        options: MONGO_OPERATORS.map((o) => ({ label: o.name, type: 'keyword', detail: o.signature, info: o.detail })),
        validFor: /^\$?[\w]*$/,
      }
    }

    // --- dynamic vocab (collections/fields from the Explorer cache) ----------
    const cid = acConnId
    if (!cid) return null
    const db = currentDb || profile?.database || ''
    if (!db) return null
    const sc = explorer.cache[cid]?.bySchema?.[db]

    // 1) `db.` → collection names of this database
    const dotted = ctx.matchBefore(/\bdb\.[\w$]*$/)
    if (dotted && isCollectionPrefix(dotted.text)) {
      const from = dotted.from + dotted.text.lastIndexOf('.') + 1
      const colls = sc?.tables
      if (!colls) {
        void explorer.loadSchemaChildren(cid, db)
        return null
      }
      return {
        from,
        options: colls.map((t) => ({ label: t.name, type: 'class' })),
        validFor: /^[\w$]*$/,
      }
    }

    // 2) field context → sampled fields of the statement's collection
    const coll = parseMongoCollection(ctx.state.doc.toString())
    if (!coll) return null
    const word = ctx.matchBefore(/[\w$]*$/)
    if (!word || (word.from === word.to && !ctx.explicit)) return null
    // don't fire right after a dot (method access, e.g. `db.coll.`)
    if (word.from > 0 && ctx.state.sliceDoc(word.from - 1, word.from) === '.') return null
    const cols = sc?.tableDetails?.[coll]?.columns
    if (!cols) {
      void explorer.loadTableDetail(cid, db, coll)
      return null
    }
    if (cols.length === 0) return null
    return {
      from: word.from,
      options: cols.map((c) => ({ label: c.name, type: 'property', detail: c.data_type })),
      validFor: /^[\w$]*$/,
    }
  }

  // ---- lint tầng 1 (phase-2 §2b): backend parse-only + schema-aware client ----
  async function lintDoc(doc: string): Promise<Diagnostic[]> {
    if (!tab.connectionId || isOrphan) return []
    // MongoDB queries are mongosh (db.<coll>.find({…})), not SQL — the SQL parser/
    // schema linter mis-flags them (misleading red squiggles), so skip lint here.
    if (tab.systemType === 'mongodb') return []
    const backend = await lintSql(tab.systemType, doc)
    return [...toCmDiagnostics(doc, backend), ...schemaLints(doc, knownTables, tab.systemType)]
  }

  function onChange(doc: string) {
    tab.state.query = doc
    tabs.setDirty(tab.id, doc !== savedQuery)
    tabs.schedulePersist()
  }

  async function run() {
    if (!editor || !tab.connectionId) {
      if (!tab.connectionId) toasts.error('Tab has no connection — pick one in the toolbar dropdown')
      return
    }
    editor.clearErrors()
    const doc = editor.getDoc()
    const range = editor.getSelectionRange()
    // Selection → run EXACTLY the selected text (split into statements, offsets
    // rebased to the document so error positions stay accurate); else run all.
    const statements =
      range.from === range.to
        ? splitStatements(doc, tab.systemType)
        : splitStatements(doc.slice(range.from, range.to), tab.systemType).map((s) => {
            const from = s.from + range.from
            const { line, col } = offsetToLineCol(doc, from)
            return { ...s, from, to: s.to + range.from, startLine: line, startCol: col }
          })
    if (statements.length === 0) {
      toasts.show('No statement to run')
      return
    }
    if (!ensureConnected()) return
    if (!(await confirmDangerous(statements))) return
    const cid = await resolveRunConn()
    if (!cid) return
    runConnId = cid
    ui.showResultPanel() // running a statement always reveals the (possibly hidden) result panel
    results.clearExplain(tab.id) // Run closes the Query Plan sub-tab, focuses results
    await results.run(tab.id, cid, statements, runOpts())
    showExecErrors()
  }

  // ---- open-transaction indicator -------------------------------------------
  // A connection left inside a transaction keeps ONE snapshot (REPEATABLE READ)
  // and hides its writes from everyone else — the classic "the editor shows
  // cached data" trap. results.run tracks the state per run-connection; here we
  // surface it and offer Commit/Rollback (the always-on BEGIN/COMMIT/ROLLBACK
  // buttons removed in AUDIT-2 are NOT back — this appears only when a
  // transaction is actually open).
  const txnConnId = $derived(runConnId ?? tab.connectionId)
  const txnPending = $derived(results.inTransaction(txnConnId))

  async function endTxn(kind: 'COMMIT' | 'ROLLBACK') {
    const cid = txnConnId
    if (!cid) return
    await results.run(tab.id, cid, [{ sql: kind, from: 0, to: kind.length, startLine: 1, startCol: 1 }])
    showExecErrors()
  }

  // Closing the connection drops the server-side transaction with it.
  $effect(() => {
    const cid = txnConnId
    const connected = !!connections.byId(cid ?? '')?.connected
    if (!cid || connected) return
    untrack(() => results.clearTxn(cid))
  })

  // The Monaco editor inside SqlEditor is created only after Monaco has loaded —
  // later than this component (and the SqlEditor component) mounts. Focus and
  // auto-run wait for it: run() before that read an empty document ("No
  // statement to run") and focus() did nothing.
  let editorReady = $state(false)

  // Focus the editor when a Query tab opens (e.g. Ctrl/Cmd+N) so you can type
  // immediately.
  let focusedOnce = false
  $effect(() => {
    if (!editorReady || focusedOnce) return
    focusedOnce = true
    requestAnimationFrame(() => {
      // The editor loads a moment after the tab opens. A tab in the background (or
      // restored at start-up) must not take focus at all, and if the user has
      // already put the cursor in a field by then (the Database/Schema dropdown, the
      // connections search…) leave it there: taking focus would send what they type
      // into the editor.
      if (tabs.activeTabId !== tab.id && tabs.activeTabId1 !== tab.id) return
      const a = document.activeElement as HTMLElement | null
      if (a && (a.matches('input, textarea, select') || a.isContentEditable)) return
      editor?.focus()
    })
  })

  // Auto-run once when a tab is opened with autoRun (Execute routine dialog):
  // the editor is seeded with the CALL/SELECT and executed immediately so the
  // result grid shows the routine's output.
  let autoRan = false
  $effect(() => {
    if (autoRan || !editorReady || !editor || !tab.state.autoRun) return
    autoRan = true
    tab.state.autoRun = false
    untrack(() => void run())
  })

  async function runAtCursor() {
    if (!editor || !tab.connectionId) return
    editor.clearErrors()
    const doc = editor.getDoc()
    const stmt = statementAtOffset(doc, editor.getCursorOffset(), tab.systemType)
    if (!stmt) return
    if (!ensureConnected()) return
    if (!(await confirmDangerous([stmt]))) return
    const cid = await resolveRunConn()
    if (!cid) return
    runConnId = cid
    ui.showResultPanel() // running a statement always reveals the (possibly hidden) result panel
    results.clearExplain(tab.id) // Run closes the Query Plan sub-tab, focuses results
    await results.run(tab.id, cid, [stmt], runOpts())
    showExecErrors()
  }

  function showExecErrors() {
    const e = results.get(tab.id)
    if (!e || !editor) return
    const errs = e.subResults
      .filter((s) => s.kind === 'error' && s.error && s.error.code !== 'CANCELLED')
      .map((s) => {
        const pos = mapErrorToDocument(s.statement, s.error!)
        // statement-level errors highlight the whole statement
        const stmtLines = s.statement.sql.split('\n')
        const endLine = s.statement.startLine + stmtLines.length - 1
        const endCol =
          stmtLines.length === 1
            ? s.statement.startCol + stmtLines[0].length
            : stmtLines[stmtLines.length - 1].length + 1
        return s.error!.position
          ? { line: pos.line, col: pos.col, message: s.error!.message }
          : { line: pos.line, col: pos.col, endLine, endCol, message: s.error!.message }
      })
    if (errs.length > 0) editor.showErrors(errs)
  }

  function cancel() {
    const cid = runConnId ?? tab.connectionId
    if (cid) void results.cancel(tab.id, cid)
  }


  // Đồng hồ "running Ns" + cảnh báo query chạy lâu (> ngưỡng Settings) — T11.
  let nowMs = $state(Date.now())
  let longRunWarned = $state(false)
  const runningSecs = $derived(
    exec?.running && exec.startedAt ? Math.max(0, Math.floor((nowMs - exec.startedAt) / 1000)) : 0,
  )
  $effect(() => {
    if (!exec?.running) {
      longRunWarned = false
      return
    }
    const iv = setInterval(() => {
      nowMs = Date.now()
      if (!longRunWarned && exec.startedAt && nowMs - exec.startedAt > settings.value.longRunningWarnMs) {
        longRunWarned = true
        toasts.show(`Query still running > ${Math.round(settings.value.longRunningWarnMs / 1000)}s — press Esc to cancel`)
      }
    }, 500)
    return () => clearInterval(iv)
  })

  // Format SQL (Ctrl+Shift+F) — dialect-aware, giữ 1 transaction để undo
  function doFormat() {
    if (!editor) return
    // MongoDB queries are mongosh, not SQL — sql-formatter would corrupt them.
    if (tab.systemType === 'mongodb') return
    const doc = editor.getDoc()
    const formatted = formatSql(tab.systemType, doc)
    if (formatted !== doc) editor.setDoc(formatted)
  }

  // T21 — shortcut Ctrl+Shift+F từ App.svelte phát tín hiệu qua ui.formatTick;
  // chỉ tab đang active mới format (tránh format editor nền khi split).
  $effect(() => {
    void ui.formatTick
    if (ui.formatTick > 0 && tabs.active?.id === tab.id) untrack(() => doFormat())
  })

  // Explain (Ctrl+Shift+E) — show the Query Plan INSIDE the Result panel (a
  // "Query Plan" sub-tab), not a new editor tab. Runs on the SAME connection/
  // database/schema the query runs on (resolveRunConn) so it sees the right tables.
  async function runExplainSql(sql: string, actual: boolean) {
    if (!ensureConnected()) return
    const cid = await resolveRunConn()
    if (!cid) return
    ui.showResultPanel() // Explain reveals the (possibly hidden) result panel
    await results.runExplain(tab.id, cid, sql, actual)
  }
  async function doExplain() {
    if (!editor || !tab.connectionId) return
    const doc = editor.getDoc()
    const stmt = statementAtOffset(doc, editor.getCursorOffset(), tab.systemType)
    if (!stmt) return
    // Default to Actual on engines that support EXPLAIN ANALYZE (PG/MariaDB/MySQL/
    // MSSQL); engines without an actual mode fall back to estimated. DML + actual is
    // guarded by the backend (rolled back on PG, blocked elsewhere).
    let cap = explainCap
    if (!cap) {
      try {
        cap = await ipc.explainCapability(tab.connectionId)
      } catch {
        cap = null
      }
    }
    await runExplainSql(stmt.sql, cap?.actual_kind === 'analyze')
  }
  const explain = $derived(results.explainOf(tab.id))
  // The result panel shows only once this tab has run something (see comment at
  // the exec declaration) and isn't manually hidden.
  const resultVisible = $derived(!ui.resultPanelHidden && (!!exec || !!explain))
  // Capability drives the Actual toggle visibility inside the plan view.
  let explainCap = $state<ipc.EngineCapability | null>(null)
  $effect(() => {
    void tab.connectionId
    untrack(async () => {
      if (!tab.connectionId) {
        explainCap = null
        return
      }
      try {
        explainCap = await ipc.explainCapability(tab.connectionId)
      } catch {
        explainCap = null
      }
    })
  })
  function explainSetActual(actual: boolean) {
    // Actual is the default mode; toggling just re-runs. DML safety is enforced by
    // the backend (rolled back on PostgreSQL, blocked on other engines).
    const st = results.explainOf(tab.id)
    if (st) void runExplainSql(st.sql, actual)
  }
  function explainReExplain() {
    const st = results.explainOf(tab.id)
    if (st) void runExplainSql(st.sql, st.actual)
  }
  function explainClose() {
    results.clearExplain(tab.id)
  }

  // Ctrl+S / Cmd+S — save the editor content to a .sql file via a native save
  // dialog (AUDIT-5 item 5). In the browser (demo/tests) fall back to saving a
  // named snippet, since there is no file system.
  async function saveSnippet() {
    if (!editor) return
    // Settings → Editor → "Format on save": tidy the statement first, so what
    // lands in the file is what the editor now shows.
    if (settings.value.formatOnSave) doFormat()
    const sqlText = editor.getDoc().trim()
    if (!sqlText) return
    if (IS_TAURI) {
      const { save: saveFileDialog } = await import('@tauri-apps/plugin-dialog')
      const suggested = `${(tab.title || 'query').replace(/[^\w.-]+/g, '_')}.sql`
      const path = await saveFileDialog({ defaultPath: suggested, filters: [{ name: 'SQL', extensions: ['sql'] }] })
      if (!path) return
      try {
        await ipc.writeTextFile(path, sqlText.endsWith('\n') ? sqlText : `${sqlText}\n`)
        savedQuery = editor.getDoc()
        tabs.setDirty(tab.id, false)
        toasts.success(`Saved → ${path}`)
      } catch (e) {
        toasts.error(String(e))
      }
      return
    }
    const name = window.prompt('Snippet name:', tab.title)
    if (!name) return
    await snippets.save(name, sqlText, tab.systemType === 'orphan' ? null : tab.systemType)
    toasts.success(`Saved snippet "${name}"`)
  }

  function jump(line: number, col: number) {
    editor?.jumpTo(line, col)
  }

  // ---- editor/result resizable split ----
  let container = $state<HTMLDivElement | null>(null)
  let dragging = $state(false)

  function startDrag(e: PointerEvent) {
    dragging = true
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
  }

  function onDrag(e: PointerEvent) {
    if (!dragging || !container) return
    const rect = container.getBoundingClientRect()
    const h = Math.min(Math.max(e.clientY - rect.top, 120), rect.height - 100)
    ui.editorHeight = h
    ui.persistSizes()
  }
</script>

<div style="flex:1;display:flex;flex-direction:column;min-height:0" bind:this={container}>
  {#if isOrphan}
    <!-- orphaned banner — spec phase-1 §3 (badge xám ⚠ + Reassign) -->
    <div style="flex:none;display:flex;align-items:center;gap:var(--px-8);padding:var(--px-6) var(--px-12);border-bottom:var(--px-1) solid var(--border);background:var(--panel);font-size:var(--px-12)">
      <SystemBadge system="orphan" />
      <span style="color:var(--text2)">Connection was deleted · tab is orphaned</span>
      <div style="margin-left:auto">
        <select
          class="wk-select"
          onchange={(e) => {
            const id = e.currentTarget.value
            if (id) tabs.reassign(tab.id, id)
          }}
        >
          <option value="">Reassign connection…</option>
          {#each connections.profiles as p (p.id)}
            <option value={p.id}>{p.name}</option>
          {/each}
        </select>
      </div>
    </div>
  {:else if disconnected}
    <!-- disconnected banner — SPEC_v2 §12 (không chặn nội dung).
         Also the landing spot for a connection the server closed underneath us:
         `results.noteConnectionLost` flips the profile to closed and stores the
         reason, so a tab that was working an hour ago now says why it stopped
         and offers one obvious way back. -->
    <div
      data-testid="disconnected-banner"
      style="flex:none;display:flex;align-items:center;gap:var(--px-8);padding:var(--px-6) var(--px-12);border-bottom:var(--px-1) solid var(--border);background:var(--panel);font-size:var(--px-12)"
    >
      <span style="width:var(--px-7);height:var(--px-7);border-radius:50%;flex:none;background:{lostReasonText ? 'var(--error)' : 'var(--border2)'}"></span>
      <span style="color:var(--text2);font-weight:600;flex:none">{lostReasonText ? 'Connection lost' : 'Disconnected'}</span>
      {#if lostReasonText}
        <span
          style="color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap"
          title={lostReasonText}>· {lostReasonText}</span>
      {/if}
      <button
        onclick={reconnectNow}
        disabled={reconnecting}
        aria-busy={reconnecting}
        title="Open this connection again"
        style="margin-left:auto;flex:none;display:flex;align-items:center;gap:var(--px-6);background:var(--raised);border:var(--px-1) solid var(--border2);border-radius:var(--px-6);padding:var(--px-3) var(--px-10);color:var(--error);font-weight:700;font-size:var(--px-12);cursor:{reconnecting ? 'default' : 'pointer'};opacity:{reconnecting ? 0.6 : 1}"
      >
        <span class:spin={reconnecting} style="display:inline-block"><Icon name="refresh" size={12} /></span>
        {reconnecting ? 'Reconnecting…' : 'Reconnect'}
      </button>
    </div>
  {/if}

  {#if tab.systemType === 'sqlite' && profile?.connected && tab.connectionId}
    <!-- SQLite file header + PRAGMA panel — dòng 197-227 -->
    <SqliteFileHeader
      connId={tab.connectionId}
      onRunSql={(sqlText) => {
        ui.showResultPanel()
        results.clearExplain(tab.id)
        void results.run(tab.id, tab.connectionId!, splitStatements(sqlText, tab.systemType))
      }}
    />
  {/if}

  <!-- editor toolbar — port dòng 230-262 -->
  <!-- wraps on a narrow window instead of pushing Run / Format / Explain out of view -->
  <div style="flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:var(--px-6) var(--px-8);padding:var(--px-7) var(--px-12);border-bottom:var(--px-1) solid var(--border);background:var(--surface)">
    <!-- connection dropdown — dòng 231-250 -->
    <div style="position:relative">
      <div
        bind:this={connTrigger}
        onclick={openConnDrop}
        onkeydown={(e) => (e.key === 'Enter' || e.key === 'ArrowDown') && (e.preventDefault(), openConnDrop())}
        role="button"
        tabindex="0"
        aria-haspopup="listbox"
        aria-expanded={connDropOpen}
        title="Switch connection"
        class="wk-conn-trigger"
        class:open={connDropOpen}
      >
        <span style="display:flex;align-items:center;flex:none"><SystemIcon system={brandKey(profile ?? { system: tab.systemType })} size={15} /></span>
        <span style="font-size:var(--px-12);font-weight:600">{profile?.name ?? (isOrphan ? '(deleted)' : '— no connection —')}</span>
        <span style="color:var(--muted);font-size:var(--px-9)">▾</span>
      </div>
      {#if connDropOpen}
        <div onclick={() => (connDropOpen = false)} onkeydown={(e) => e.key === 'Escape' && (connDropOpen = false)} role="presentation" style="position:fixed;inset:0;z-index:39"></div>
        <div class="wk-conn-menu" data-conn-switch style="max-height:{connMaxH}px">
          <div class="wk-conn-head">Switch connection</div>
          <input
            class="ds-sel-search"
            type="text"
            placeholder="Search connections…"
            aria-label="Search connections"
            spellcheck="false"
            autocomplete="off"
            bind:value={connQuery}
            oninput={() => (connActive = 0)}
            onkeydown={connKey}
            use:autofocus
          />
          <div class="wk-conn-list" role="listbox" aria-label="Connections" bind:this={connListEl}>
            {#each connMatches as p, i (p.id)}
              <div
                onclick={() => pickConn(p.id)}
                onmousemove={() => (connActive = i)}
                onkeydown={(e) => e.key === 'Enter' && pickConn(p.id)}
                role="option"
                tabindex="-1"
                aria-selected={p.id === tab.connectionId}
                class="wk-drop-row"
                class:active={i === connActive}
                class:current={p.id === tab.connectionId}
              >
                <span class="conn-dot" class:on={p.connected} class:off={!p.connected} title={p.connected ? 'Connected' : 'Disconnected'}></span>
                <span style="flex:none;display:flex;align-items:center"><SystemIcon system={brandKey(p)} size={16} /></span>
                <div style="min-width:0;flex:1 1 auto">
                  <div style="font-size:var(--px-12_5);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{p.name}</div>
                  <div class="mono" style="font-size:var(--px-10);color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{connectionWhere(p)}</div>
                </div>
                <span style="margin-left:auto;flex:none;color:var(--primary);font-size:var(--px-12)">{p.id === tab.connectionId ? '✓' : ''}</span>
              </div>
            {:else}
              <div class="wk-conn-empty">No connection matches “{connQuery.trim()}”</div>
            {/each}
          </div>
        </div>
      {/if}
    </div>

    <!-- database dropdown (AUDIT-5 items 1 + 10) — searchable combobox to pick a
         DB within the connection (type to filter when there are many). Also shown
         for MongoDB (many databases → pick the right one for the query). -->
    {#if showDbPicker && profile?.connected}
      <div style="display:flex;align-items:center;gap:var(--px-6)">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" style="flex:none;color:var(--muted)"><ellipse cx="12" cy="5" rx="8" ry="3"></ellipse><path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5"></path><path d="M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3"></path></svg>
        <!-- re-created when a pick is refused, so it shows the database the tab
             actually uses (the combobox keeps the text it was given otherwise) -->
        {#key dbPickerKey}
        <SearchSelect
          value={currentDb || null}
          options={dbOptions}
          placeholder="(database)"
          title="Database"
          legible
          onChange={(v) => v && pickDatabase(v)}
        />
        {/key}
      </div>
    {/if}

    <!-- schema dropdown — only for schema-based systems (Postgres/MSSQL); a
         database with multiple schemas. Scopes autocomplete (+ PG search_path). -->
    {#if supportsSchemaSwitch && profile?.connected && schemaOptions.length > 0}
      <div style="display:flex;align-items:center;gap:var(--px-6)">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" style="flex:none;color:var(--muted)"><path d="M3 7h18M3 12h18M3 17h18"></path></svg>
        <SearchSelect
          value={selectedSchema || dbDefaultSchema || null}
          options={schemaOptions}
          placeholder="(schema)"
          title="Schema"
          legible
          onChange={(v) => v && pickSchema(v)}
        />
      </div>
    {/if}

    <!-- Run / Cancel — dòng 252-254 -->
    {#if exec?.running}
      <div
        onclick={cancel}
        onkeydown={(e) => e.key === 'Enter' && cancel()}
        role="button"
        tabindex="0"
        title={kbd('Cancel (Ctrl+F5 / Esc)')}
        class="ds-danger" style="display:flex;align-items:center;gap:var(--px-7);border-radius:var(--px-7);padding:var(--px-5) var(--px-13);cursor:pointer;font-weight:600;font-size:var(--px-12)"
      >
        <span>■</span><span>{exec.cancelling ? 'Cancelling…' : 'Cancel'}</span><span
          class="mono"
          style="opacity:.85;font-size:var(--px-10)">running {runningSecs}s{exec.receivedRows
            ? ` · ${exec.receivedRows.toLocaleString()} rows`
            : ''}</span>
      </div>
    {:else}
      <div
        onclick={run}
        onkeydown={(e) => e.key === 'Enter' && run()}
        role="button"
        tabindex="0"
        title="Run (F5) — runs the selection if any"
        style="display:flex;align-items:center;gap:var(--px-7);background:var(--primary-solid);color:var(--hex-fff);border-radius:var(--px-7);padding:var(--px-5) var(--px-13);cursor:{isOrphan || !tab.connectionId ? 'not-allowed' : 'pointer'};opacity:{isOrphan || !tab.connectionId ? 0.5 : 1};font-weight:600;font-size:var(--px-12)"
      >
        <span>▶</span><span>Run</span><span class="mono" style="font-size:var(--px-10);font-weight:500">F5</span>
      </div>
    {/if}

    <!-- Open transaction — the one state in which this connection stops seeing
         other sessions' commits (pinned snapshot) and its own writes stay
         invisible to them. Shown only while a transaction is actually open. -->
    {#if txnPending}
      <div
        class="mono"
        title="This connection is inside an open transaction: it keeps ONE snapshot of the data (so other sessions' changes may not appear) and its writes are not committed yet."
        style="display:flex;align-items:center;gap:var(--px-6);background:color-mix(in srgb, var(--warn) 18%, transparent);border:var(--px-1) solid var(--warn);color:var(--warn);border-radius:var(--px-7);padding:var(--px-3) var(--px-8);font-size:var(--px-11);font-weight:700"
      >
        <span>⚠ TXN open</span>
        <span
          onclick={() => endTxn('COMMIT')}
          onkeydown={(e) => e.key === 'Enter' && endTxn('COMMIT')}
          role="button"
          tabindex="0"
          title="COMMIT the open transaction"
          style="cursor:pointer;text-decoration:underline">Commit</span
        >
        <span
          onclick={() => endTxn('ROLLBACK')}
          onkeydown={(e) => e.key === 'Enter' && endTxn('ROLLBACK')}
          role="button"
          tabindex="0"
          title="ROLLBACK the open transaction"
          style="cursor:pointer;text-decoration:underline">Rollback</span
        >
      </div>
    {/if}

    <!-- Format (Ctrl+Shift+F) + Explain (Ctrl+Shift+E, text — visual plan Phase 5) -->
    <!-- Format uses sql-formatter → corrupts mongosh; hide it for MongoDB tabs. -->
    {#if tab.systemType !== 'mongodb'}
      <div class="wk-tbtn" onclick={doFormat} onkeydown={(e) => e.key === 'Enter' && doFormat()} role="button" tabindex="0" title={kbd('Format SQL (Ctrl+Shift+F)')}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><line x1="4" y1="6" x2="20" y2="6"></line><line x1="4" y1="12" x2="14" y2="12"></line><line x1="4" y1="18" x2="18" y2="18"></line></svg>Format
      </div>
    {/if}
    <div class="wk-tbtn" onclick={doExplain} onkeydown={(e) => e.key === 'Enter' && doExplain()} role="button" tabindex="0" title={kbd('Explain (Ctrl+Shift+E) — visual query plan')}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="20" x2="6" y2="13"></line><line x1="12" y1="20" x2="12" y2="8"></line><line x1="18" y1="20" x2="18" y2="11"></line></svg>Explain
    </div>
    {#if tab.systemType === 'cassandra'}
      <!-- Per-statement consistency level (CQL only) — overrides the connection default. -->
      <select
        class="mono"
        title="Consistency level for statements run from this editor"
        bind:value={cqlConsistency}
        style="background:var(--panel);border:var(--px-1) solid var(--border);border-radius:var(--px-6);padding:var(--px-3) var(--px-6);font-size:var(--px-11);color:var(--text)"
      >
        {#each ['LOCAL_QUORUM', 'QUORUM', 'ONE', 'TWO', 'THREE', 'ALL', 'LOCAL_ONE', 'EACH_QUORUM', 'ANY', 'SERIAL', 'LOCAL_SERIAL'] as lvl (lvl)}
          <option value={lvl}>{lvl}</option>
        {/each}
      </select>
      <!-- Ring (prototype dòng 257-259) — mở Ring Topology, màu accent Cassandra -->
      <div class="wk-tbtn" style="color:var(--sacc-cyan)" onclick={() => tab.connectionId && tabs.openCassandraRing(tab.connectionId)} onkeydown={(e) => e.key === 'Enter' && tab.connectionId && tabs.openCassandraRing(tab.connectionId)} role="button" tabindex="0" title="Ring Topology">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9" stroke-dasharray="3 3"></circle><circle cx="12" cy="3" r="2" fill="currentColor" stroke="none"></circle><circle cx="20" cy="17" r="2" fill="currentColor" stroke="none"></circle><circle cx="4" cy="17" r="2" fill="currentColor" stroke="none"></circle></svg>Ring
      </div>
    {/if}
    <div style="margin-left:auto">
      {#if exec && !exec.running}
        <span class="mono" style="font-size:var(--px-11);color:var(--muted)">{exec.totalMs} ms</span>
      {/if}
    </div>
  </div>

  <!-- editor — fills the pane when the result panel is hidden, else fixed height -->
  <div style={resultVisible ? `height:${ui.editorHeight}px;flex:none` : 'flex:1;min-height:0'}>
    <SqlEditor
      bind:this={editor}
      value={initialQuery}
      system={editorSystem}
      schema={completionSchema}
      {defaultSchema}
      columnSource={tab.systemType === 'mongodb' ? mongoCompletionSource : columnSource}
      dynamicFunctions={dynFns}
      lintSource={lintDoc}
      {onChange}
      onRun={run}
      onRunAtCursor={runAtCursor}
      onCancel={cancel}
      onFormat={doFormat}
      onExplain={doExplain}
      onSaveSnippet={saveSnippet}
      onReady={() => (editorReady = true)}
    />
  </div>

  {#if resultVisible}
  <!-- split handle editor/result -->
  <div
    style="flex:none;height:var(--px-5);cursor:row-resize;background:var(--border)"
    role="separator"
    aria-orientation="horizontal"
    onpointerdown={startDrag}
    onpointermove={onDrag}
    onpointerup={() => (dragging = false)}
  ></div>

  <!-- results — only rendered once the tab has run a statement/Explain -->
  <div style="min-height:0;flex:1;display:flex;flex-direction:column">
    <ResultPanel
      {exec}
      connId={runConnId ?? tab.connectionId}
      system={tab.systemType}
      active={tabs.active?.id === tab.id}
      accent={systemMeta(tab.systemType).accent}
      onJump={jump}
      onLoadMore={(idx) => results.fetchMoreCql(tab.id, idx)}
      editTarget={resultEditTarget}
      readOnlyReason={resultReadOnly}
      {explain}
      capability={explainCap}
      onExplainActual={explainSetActual}
      onExplainReExplain={explainReExplain}
      onExplainClose={explainClose}
      onHide={() => (ui.resultPanelHidden = true)}
    />
  </div>
  {/if}
</div>

{#if dangerPrompt}
  <!-- Destructive-statement confirm. Backdrop click does NOT confirm/close;
       use Cancel / Run anyway / Escape. -->
  <div
    onkeydown={(e) => { if (e.key === 'Escape') answerDanger(false) }}
    role="presentation"
    style="position:fixed;inset:0;background:var(--rgba-0-0-0-_5);display:flex;align-items:center;justify-content:center;z-index:90"
  >
    <div
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      style="background:var(--surface);border:var(--px-1) solid var(--border2);border-radius:var(--px-14);padding:var(--px-18);min-width:var(--px-360);max-width:var(--px-520);box-shadow:0 var(--px-24) var(--px-60) var(--rgba-0-0-0-_55)"
    >
      <div style="display:flex;align-items:center;gap:var(--px-8);margin-bottom:var(--px-8)">
        <span style="color:var(--error);font-size:var(--px-16)">⚠</span>
        <span style="font-size:var(--px-14);font-weight:600;color:var(--text)">Delete all rows without a filter?</span>
      </div>
      <div style="font-size:var(--px-12_5);color:var(--text2);line-height:1.45;margin-bottom:var(--px-10)">
        {dangerPrompt.items.length === 1 ? 'This statement' : `${dangerPrompt.items.length} statements`} will remove every row from the target
        {dangerPrompt.items.length === 1 ? 'table' : 'tables'}. This cannot be undone.
      </div>
      <div style="max-height:var(--px-200);overflow:auto;background:var(--panel);border:var(--px-1) solid var(--border);border-radius:var(--px-8);padding:var(--px-8);margin-bottom:var(--px-16)">
        {#each dangerPrompt.items as d (d.index)}
          <div class="mono" style="font-size:var(--px-11_5);color:var(--text);white-space:pre-wrap;word-break:break-word;padding:var(--px-2) 0">
            <span style="color:var(--error);font-weight:700">{d.kind === 'truncate' ? 'TRUNCATE' : 'DELETE (no WHERE)'}</span> · {d.sql}
          </div>
        {/each}
      </div>
      <div style="display:flex;gap:var(--px-8);justify-content:flex-end">
        <span use:autofocus onclick={() => answerDanger(false)} onkeydown={(e) => e.key === 'Enter' && answerDanger(false)} role="button" tabindex="0" class="cfm-btn">Cancel</span>
        <span onclick={() => answerDanger(true)} onkeydown={(e) => e.key === 'Enter' && answerDanger(true)} role="button" tabindex="0" class="cfm-btn danger">Run anyway</span>
      </div>
    </div>
  </div>
{/if}

<style>
  /* Reconnect in progress — same spinning-glyph idiom as the Refresh rule. */
  .spin {
    animation: wk-spin 900ms linear infinite;
  }
  @keyframes wk-spin {
    to {
      transform: rotate(360deg);
    }
  }
  /* nút toolbar editor — dòng 255 */
  .wk-tbtn {
    display: flex;
    align-items: center;
    gap: var(--px-6);
    color: var(--text2);
    font-size: var(--px-12);
    background: var(--panel);
    border: var(--px-1) solid var(--border);
    border-radius: var(--px-7);
    padding: var(--px-5) var(--px-10);
    cursor: pointer;
  }
  .wk-tbtn:hover {
    background: var(--hover);
  }
  .wk-conn-trigger {
    display: flex;
    align-items: center;
    gap: var(--px-7);
    background: var(--panel);
    border: var(--px-1) solid var(--border);
    border-radius: var(--px-7);
    padding: var(--px-4) var(--px-9);
    cursor: pointer;
  }
  .wk-conn-trigger.open {
    border-color: var(--primary);
    box-shadow: var(--ring-soft);
  }
  /* never taller than the room under the trigger (max-height set on open);
     only the list scrolls, the title and the search box stay put */
  .wk-conn-menu {
    position: absolute;
    top: var(--px-34);
    left: 0;
    z-index: 40;
    display: flex;
    flex-direction: column;
    gap: var(--px-4);
    width: var(--px-300);
    background: var(--surface);
    border: var(--px-1) solid var(--border2);
    border-radius: var(--px-10);
    box-shadow: var(--shadow-md);
    padding: var(--px-6);
    overflow: hidden;
  }
  .wk-conn-head {
    flex: none;
    font-size: var(--px-10);
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--muted);
    padding: var(--px-2) var(--px-4) 0;
  }
  .wk-conn-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
  }
  .wk-drop-row {
    display: flex;
    align-items: center;
    gap: var(--px-9);
    padding: var(--px-6) var(--px-9);
    border-radius: var(--px-7);
    cursor: pointer;
  }
  .wk-drop-row.active {
    background: var(--hover);
  }
  .wk-drop-row.current {
    background: color-mix(in srgb, var(--primary) 13%, transparent);
  }
  .wk-drop-row.current.active {
    background: color-mix(in srgb, var(--primary) 19%, transparent);
  }
  .wk-conn-empty {
    padding: var(--px-8) var(--px-9);
    font-size: var(--px-12);
    color: var(--muted);
  }
  .wk-select {
    background: var(--surface);
    border: var(--px-1) solid var(--input);
    border-radius: var(--px-5);
    padding: var(--px-2) var(--px-6);
    font-size: var(--px-11_5);
    color: var(--text);
  }
</style>
