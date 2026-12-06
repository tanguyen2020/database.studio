// Object Explorer cache — lazy-loaded catalog data per connection, with
// per-node refresh (no full-tree reloads).

import * as ipc from '$lib/ipc'
import { toasts } from '$lib/stores/toast.svelte'
import type {
  ColumnInfo,
  ConstraintInfo,
  IndexInfo,
  PartitionInfo,
  RoutineInfo,
  SchemaInfo,
  SequenceInfo,
  TableInfo,
  TriggerInfo,
} from '$lib/types'

export interface TableDetail {
  columns?: ColumnInfo[]
  indexes?: IndexInfo[]
  constraints?: ConstraintInfo[]
  partitions?: PartitionInfo[]
  /** Why a part of the detail is missing. allSettled keeps the parts that loaded,
   *  but an empty list and a failed query look identical in the tree — the node
   *  would just vanish. Keep the reason so it can be shown instead. */
  errors?: { columns?: string; indexes?: string; constraints?: string; partitions?: string }
}

export interface SchemaCache {
  tables?: TableInfo[]
  routines?: RoutineInfo[]
  triggers?: TriggerInfo[]
  sequences?: SequenceInfo[]
  /** keyed by table name */
  tableDetails: Record<string, TableDetail>
}

export interface ConnCache {
  schemas?: SchemaInfo[]
  /** all databases on the server (Postgres) — `current` marks the connected one */
  databases?: ipc.DatabaseInfo[]
  /** keyed by schema name */
  bySchema: Record<string, SchemaCache>
  loading: Set<string>
  error?: string
}

/** Streaming (Kafka/NATS) explorer cache — topics / JetStream streams per conn. */
export interface StreamingCache {
  kafkaTopics?: ipc.KafkaTopic[]
  natsStreams?: ipc.NatsJsStream[]
  loading: boolean
  error?: string
}

class ExplorerStore {
  cache = $state<Record<string, ConnCache>>({})
  streaming = $state<Record<string, StreamingCache>>({})
  // Redis: a per-connection tick the sidebar key browser watches so it reloads the
  // key list after a mutation from a key-viewer tab (delete / add / TTL change).
  redisTick = $state<Record<string, number>>({})
  bumpRedis(connId: string) {
    this.redisTick[connId] = (this.redisTick[connId] ?? 0) + 1
  }
  // Elasticsearch: index / management tabs bump this after create / delete / docs
  // changes so the sidebar's EsExplorer re-reads its lists (doc counts change).
  esTick = $state<Record<string, number>>({})
  bumpEs(connId: string) {
    this.esTick[connId] = (this.esTick[connId] ?? 0) + 1
  }

  // RabbitMQ: queue/exchange tabs bump this after publish/purge/delete/declare so
  // the RabbitMQ workspace re-reads its lists (message counts change).
  rabbitTick = $state<Record<string, number>>({})
  bumpRabbit(connId: string) {
    this.rabbitTick[connId] = (this.rabbitTick[connId] ?? 0) + 1
  }
  // A per-connection tick the Explorer tree watches so another component can ask
  // it to reload from scratch — used by the Connections toolbar Refresh, which
  // reconnects the connection and then needs the tree re-read from the server.
  reloadTick = $state<Record<string, number>>({})
  bumpReload(connId: string) {
    this.reloadTick[connId] = (this.reloadTick[connId] ?? 0) + 1
  }
  /** connections whose tree is being re-read right now (drives the row's spinning Refresh) */
  treeRefreshing = $state<Record<string, boolean>>({})
  // NATS: a per-(conn,stream,subject) tick the open subject-messages tab watches so it
  // reloads (→ shows empty) after the sidebar purges that subject's messages.
  natsMsgTick = $state<Record<string, number>>({})
  bumpNatsSubject(connId: string, stream: string, subject: string) {
    const k = `${connId}:${stream}:${subject}`
    this.natsMsgTick[k] = (this.natsMsgTick[k] ?? 0) + 1
  }
  // Kafka: a per-(conn,topic) tick the open consumer tab watches so it clears its
  // displayed messages after the sidebar purges that topic (Clear messages).
  kafkaMsgTick = $state<Record<string, number>>({})
  bumpKafkaTopic(connId: string, topic: string) {
    const k = `${connId}:${topic}`
    this.kafkaMsgTick[k] = (this.kafkaMsgTick[k] ?? 0) + 1
  }
  // The schema/database node currently selected in the tree (public / dbo / a database).
  // Drives the enabled state of the sidebar "View ER" / "Generate Scripts" toolbar
  // buttons: `connId` is the connection to act on (a sub-connection for a foreign
  // database), `base` is the owning sidebar connection used to match the selection.
  selectedSchema = $state<{ connId: string; base: string; system: string; schema: string } | null>(null)

  // The database (and schema, when the tree reaches that deep) the current tree
  // selection points at, for binding a NEW Query Editor tab (sidebar "New query
  // console" / Ctrl+N). Resolved from the selection's name alone — no sub-connection
  // needed — so it works on single-click of any node: a schema, a folder, or an
  // object (table/view/function/procedure/trigger/sequence/column) inside it.
  // `base` is the owning sidebar connection used to match the selection.
  selectedDatabase = $state<{ base: string; database: string; schema?: string } | null>(null)

  /** Load Kafka topics / NATS streams for the streaming explorer tree. */
  async loadStreaming(connId: string, system: string, force = false) {
    const cur = this.streaming[connId]
    if (cur && (cur.kafkaTopics || cur.natsStreams) && !force) return
    this.streaming[connId] = { ...(cur ?? {}), loading: true, error: undefined }
    try {
      if (system === 'kafka') {
        const kafkaTopics = await ipc.kafkaTopics(connId)
        this.streaming[connId] = { kafkaTopics, loading: false }
      } else if (system === 'nats') {
        const natsStreams = await ipc.natsJsStreams(connId)
        this.streaming[connId] = { natsStreams, loading: false }
      } else {
        this.streaming[connId] = { loading: false }
      }
    } catch (e) {
      this.streaming[connId] = { ...(this.streaming[connId] ?? { loading: false }), loading: false, error: String(e) }
    }
  }

  /** Reload streaming metadata (after create/delete/purge). */
  refreshStreaming(connId: string) {
    const system = this.streaming[connId]?.kafkaTopics ? 'kafka' : this.streaming[connId]?.natsStreams ? 'nats' : ''
    if (system) void this.loadStreaming(connId, system, true)
  }

  private conn(connId: string): ConnCache {
    if (!this.cache[connId]) {
      this.cache[connId] = { bySchema: {}, loading: new Set() }
    }
    return this.cache[connId]
  }

  private schema(connId: string, schema: string): SchemaCache {
    const c = this.conn(connId)
    if (!c.bySchema[schema]) {
      c.bySchema[schema] = { tableDetails: {} }
    }
    return c.bySchema[schema]
  }

  isLoading(connId: string, key: string): boolean {
    return this.cache[connId]?.loading.has(key) ?? false
  }

  private async track<T>(
    connId: string,
    key: string,
    work: () => Promise<T>,
    /** Keep the failure out of `c.error`. The tree swaps the WHOLE subtree for that
     *  message, which is right for "could not list schemas" and badly wrong for one
     *  table whose indexes are not readable — that used to blank the Explorer. */
    quiet = false,
  ): Promise<T | null> {
    const c = this.conn(connId)
    c.loading = new Set([...c.loading, key])
    if (!quiet) c.error = undefined
    try {
      return await work()
    } catch (e) {
      if (!quiet) c.error = String(e)
      return null
    } finally {
      const next = new Set(c.loading)
      next.delete(key)
      c.loading = next
    }
  }

  async loadSchemas(connId: string, force = false) {
    const c = this.conn(connId)
    if (c.schemas && !force) return
    await this.track(connId, 'schemas', async () => {
      c.schemas = await ipc.listSchemas(connId)
    })
  }

  /** Load the server's database list (Postgres). Best-effort — failures are
   *  swallowed so a missing privilege doesn't blank the whole tree. */
  async loadDatabases(connId: string, force = false) {
    const c = this.conn(connId)
    if (c.databases && !force) return
    try {
      c.databases = await ipc.listDatabases(connId)
    } catch {
      c.databases = []
    }
  }

  async loadSchemaChildren(connId: string, schema: string, force = false) {
    const sc = this.schema(connId, schema)
    if (sc.tables && !force) return
    if (force) sc.tableDetails = {}
    await this.track(connId, `schema:${schema}`, async () => {
      // Load each object list INDEPENDENTLY and assign as soon as it resolves:
      //  - tables appear immediately (don't wait for slower routines/triggers),
      //  - one failing query (e.g. MSSQL triggers on SQL Server < 2017) doesn't
      //    blank the rest — it just falls back to [] and reports which failed.
      const failed: string[] = []
      const load = <T>(label: string, assign: (v: T[]) => void, p: Promise<T[]>): Promise<void> =>
        p.then(assign, (e) => {
          failed.push(label)
          console.error(`loadSchemaChildren ${label} failed:`, e)
          assign([])
        })
      await Promise.all([
        // no per-table size: the tree shows row counts, never sizes, and on
        // PostgreSQL the size alone was seconds on a schema of thousands
        load('tables', (v) => (sc.tables = v), ipc.listTables(connId, schema, { sizes: false })),
        load('routines', (v) => (sc.routines = v), ipc.listRoutines(connId, schema)),
        load('triggers', (v) => (sc.triggers = v), ipc.listTriggers(connId, schema)),
        load('sequences', (v) => (sc.sequences = v), ipc.listSequences(connId, schema)),
      ])
      if (failed.length) toasts.error(`Some objects failed to load (${failed.join(', ')})`)
    })
  }

  async loadTableDetail(connId: string, schema: string, table: string, force = false) {
    const sc = this.schema(connId, schema)
    if (sc.tableDetails[table]?.columns && !force) return
    // Coalesce concurrent requests for the same table. Autocomplete asks on every
    // keystroke while the first answer is still in flight, and each call is 4
    // round-trips (columns/indexes/constraints/partitions) — without this a few
    // fast keystrokes queue dozens of duplicate queries and the columns land even
    // later than they had to.
    const flightKey = `${connId}|${schema}|${table}`
    if (force) this.detailFlights.delete(flightKey)
    const inFlight = this.detailFlights.get(flightKey)
    if (inFlight) return inFlight
    const run = this.loadTableDetailNow(connId, schema, table).finally(() => {
      // Only clear the entry if it's still OURS: a forced reload replaces the map
      // entry while the earlier request is still running, and a blind delete would
      // drop the newer one (losing the dedupe, not correctness).
      if (this.detailFlights.get(flightKey) === run) this.detailFlights.delete(flightKey)
    })
    this.detailFlights.set(flightKey, run)
    return run
  }

  /** In-flight loadTableDetail promises, keyed conn|schema|table (see above). */
  private detailFlights = new Map<string, Promise<void>>()

  private async loadTableDetailNow(connId: string, schema: string, table: string) {
    const sc = this.schema(connId, schema)
    await this.track(
      connId,
      `table:${schema}.${table}`,
      async () => {
      // allSettled, NOT Promise.all: index/constraint introspection can fail on some
      // engines/servers, and Promise.all would then discard the columns that loaded
      // fine — so a table would expand to nothing. Columns are what matter most; keep
      // them even when indexes/constraints error (item 4 — columns for every engine).
      // Each call is wrapped so a transport that throws SYNCHRONOUSLY still lands in
      // allSettled instead of escaping it and failing the whole load. The call itself
      // stays synchronous — deferring it to a microtask would break the request
      // coalescing above, which counts on the fetch starting before the first await.
      const settle = <T>(f: () => Promise<T>): Promise<T> => {
        try {
          return f()
        } catch (e) {
          return Promise.reject(e)
        }
      }
      const [colsR, idxR, consR, partR] = await Promise.allSettled([
        settle(() => ipc.listColumns(connId, schema, table)),
        settle(() => ipc.listIndexes(connId, schema, table)),
        settle(() => ipc.listConstraints(connId, schema, table)),
        settle(() => ipc.listPartitions(connId, schema, table)),
      ])
      const why = (r: PromiseSettledResult<unknown>) =>
        r.status === 'rejected' ? String((r.reason as Error)?.message ?? r.reason) : undefined
      const errors = {
        columns: why(colsR),
        indexes: why(idxR),
        constraints: why(consR),
        partitions: why(partR),
      }
      sc.tableDetails[table] = {
        columns: colsR.status === 'fulfilled' ? colsR.value : [],
        indexes: idxR.status === 'fulfilled' ? idxR.value : [],
        constraints: consR.status === 'fulfilled' ? consR.value : [],
        partitions: partR.status === 'fulfilled' ? partR.value : [],
        errors: Object.values(errors).some(Boolean) ? errors : undefined,
      }
      },
      true,
    )
  }

  /** Refresh a single node without touching siblings. */
  async refresh(connId: string, node: { kind: 'connection' | 'schema' | 'table'; schema?: string; table?: string }) {
    switch (node.kind) {
      case 'connection': {
        const c = this.conn(connId)
        c.schemas = undefined
        c.bySchema = {}
        await this.loadSchemas(connId, true)
        break
      }
      case 'schema':
        await this.loadSchemaChildren(connId, node.schema!, true)
        break
      case 'table':
        await this.loadTableDetail(connId, node.schema!, node.table!, true)
        break
    }
  }

  /** Drop all cache for a connection (disconnect / reconnect / delete). */
  invalidate(connId: string) {
    delete this.cache[connId]
  }
}

export const explorer = new ExplorerStore()
