// Demo fixtures — chỉ dùng khi chạy NGOÀI Tauri (vite dev trong browser /
// Playwright visual test). Dữ liệu port nguyên từ mảng CONNS (dòng 3729-3741)
// + TABS (dòng 3745-3757) của Database Studio.dc.html để pixel-diff từng màn
// so được với prototype. KHÔNG bao giờ chạy trong app Tauri thật.

import type { ProfilePublic, SystemType } from './types'
import { redisDemo } from './redis/demo' // stream-workspace:redis
// stream-workspace:nats
import { natsKvDemo, natsDemoAccount, natsDemoStreamLimits } from './stream/nats-kv-demo'
import { subjectMatches } from './stream/nats-match'
import { rabbitDemo, rabbitDemoEnabled } from './rabbitmq/demo'
import { DUCK_DEMO_ID, duckDemo, duckDemoEnabled, isDuckConn } from './duckdb/demo'
import { SCYLLA_DEMO_ID, isScyllaDemo, scyllaDemoEnabled, scyllaDemoTree } from './scylla/demo'
import { VALKEY_DEMO_ID, valkeyDemoEnabled, valkeyDemoUndetected } from './valkey/demo'
import { ES_DEMO_ID, esDemo, esDemoEnabled } from './elastic/demo'
import { OS_DEMO_ID, isOsDemo, osDemo, osDemoEnabled } from './elastic/os-demo'
import { RP_DEMO_ID, redpandaDemo, redpandaDemoEnabled } from './redpanda/demo'
import { DOCDB_DEMO_ID, FERRET_DEMO_ID, docdbDemoEnabled, ferretDemoEnabled, mongoFlavorDemo } from './mongo/flavor-demo'
import { backupDemo } from './backup/demo'
import { transferDemo } from './connections/transfer-demo'
import { mcpDemo } from './mcp/demo'

export const IS_TAURI =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

const conn = (
  id: string,
  name: string,
  system: SystemType,
  host: string,
  port: number,
  database: string,
  user: string,
  group: string,
  env: ProfilePublic['env'],
  opts: Partial<ProfilePublic> = {},
): ProfilePublic => ({
  id,
  name,
  system,
  host,
  port,
  database,
  user,
  group,
  env,
  ssh: { enabled: false, host: '', port: 22, user: '', auth: 'password', password_enc: '', key_path: '' },
  ssl: false,
  ssl_ca: '',
  ssl_cert: '',
  ssl_key: '',
  sqlite_path: '',
  sqlite_mode: 'read-write',
  mssql_auth: 'sql',
  schema_registry_url: '',
  cassandra_dc: '',
  cassandra_consistency: '',
  has_password: true,
  connected: false,
  ...opts,
})

/** CONNS c1-c11 của prototype — Phase 1-2 chỉ seed các hệ đã available. */
export const DEMO_PROFILES: ProfilePublic[] = [
  conn('c1', 'Postgres', 'postgres', '10.0.1.5', 5432, 'sis_prod', 'app_ro', 'Production', 'production', {
    ssh: { enabled: true, host: 'bastion.acme.io', port: 22, user: 'app_ro', auth: 'key', password_enc: '', key_path: '~/.ssh/id_ed25519' },
    connected: true,
    latency_ms: 42,
  }),
  conn('c2', 'MySQL', 'mysql', 'localhost', 3306, 'library_db', 'root', 'Local', 'development', {
    connected: true,
    latency_ms: 8,
  }),
  conn('c3', 'MSSQL', 'mssql', '10.0.2.9', 1433, 'exams_reporting', 'sa', 'Analytics', 'staging', {
    ssl: true,
    connected: false,
  }),
  conn('c4', 'Cache Redis', 'redis', '10.0.1.7', 6379, 'db0', 'default', 'Cache', 'production', {
    connected: true,
    latency_ms: 3,
  }),
  conn('c5', 'Events Kafka', 'kafka', 'kafka-1', 9092, 'cluster', 'svc-kafka', 'Streaming', 'production', {
    ssl: true,
    connected: true,
    latency_ms: 15,
  }),
  conn('c6', 'Messaging NATS', 'nats', 'nats', 4222, 'default', 'svc-nats', 'Streaming', 'production', {
    connected: true,
    latency_ms: 5,
  }),
  conn('c7', 'Staging Postgres', 'postgres', '10.0.3.4', 5432, 'sis_staging', 'app_rw', 'Staging', 'staging', {
    connected: true,
    latency_ms: 28,
  }),
  conn('c8', 'Analytics ClickHouse', 'clickhouse', '10.0.4.2', 8123, 'lms_analytics', 'default', 'Analytics', 'staging', {
    connected: true,
    latency_ms: 11,
  }),
  conn('c9', 'MariaDB App', 'mariadb', '10.0.3.8', 3306, 'cms_db', 'root', 'Development', 'development', {
    connected: true,
    latency_ms: 6,
  }),
  conn('c10', 'Local SQLite', 'sqlite', '', 0, 'main', '', 'Local', 'local', {
    sqlite_path: '/data/attendance.db',
    connected: true,
    latency_ms: 1,
    has_password: false,
  }),
  conn('c11', 'Profiles Cassandra', 'cassandra', '10.0.5.3', 9042, 'campus_ks', 'cassandra', 'Wide Column', 'production', {
    ssl: true,
    connected: true,
    latency_ms: 9,
  }),
  conn('c12', 'Events MongoDB', 'mongodb', '10.0.6.2', 27017, 'app', 'mongo', 'Document', 'production', {
    connected: true,
    latency_ms: 5,
    has_password: false,
  }),
  conn('c13', 'Oracle', 'oracle', '10.0.7.1', 1521, 'ORCLPDB1', 'system', 'Production', 'production', {
    connected: true,
    latency_ms: 20,
  }),
]

/** TABS t1/t2/t_ma1 của prototype (các tab SQL thuộc hệ Phase 1-2). */
export const DEMO_TABS = [
  {
    id: 't1',
    connectionId: 'c1',
    connectionName: 'Postgres',
    systemType: 'postgres',
    contentType: 'sql-editor',
    title: 'students · SELECT',
    isPinned: false,
    isDirty: true,
    state: {
      query:
        "SELECT * FROM students WHERE status = 'active';\nSELECT id, first_name, last_name, email FROM students LIMIT 100;\nUPDATE enrollments SET grade = 'A' WHERE course_id = 3;\nSELECT code, title, department, credits FROM courses;",
    },
  },
  {
    id: 't2',
    connectionId: 'c1',
    connectionName: 'Postgres',
    systemType: 'postgres',
    contentType: 'sql-editor',
    title: 'top students · query',
    isPinned: false,
    isDirty: false,
    state: {
      query:
        "SELECT first_name, last_name, gpa, grade_level\nFROM students\nWHERE status = 'active'\nORDER BY gpa DESC\nLIMIT 25;",
    },
  },
  // t3-t6: tab hệ phase-sau — hiện trong TAB BAR cho khớp prototype
  // (contentType tạm sql-editor; workspace riêng đến ở Phase 3-5)
  {
    id: 't3',
    connectionId: 'c4',
    connectionName: 'Cache Redis',
    systemType: 'redis',
    contentType: 'sql-editor',
    title: 'session:* · keys',
    isPinned: false,
    isDirty: false,
    state: { query: '' },
  },
  {
    id: 't4',
    connectionId: 'c5',
    connectionName: 'Events Kafka',
    systemType: 'kafka',
    contentType: 'sql-editor',
    title: 'topic · enrollment.events',
    isPinned: false,
    isDirty: false,
    state: { query: '' },
  },
  {
    id: 't5',
    connectionId: 'c6',
    connectionName: 'Messaging NATS',
    systemType: 'nats',
    contentType: 'sql-editor',
    title: 'campus.>',
    isPinned: false,
    isDirty: false,
    state: { query: '' },
  },
  {
    id: 't6',
    connectionId: 'c1',
    connectionName: 'Postgres',
    systemType: 'postgres',
    contentType: 'sql-editor',
    title: 'sis_prod · ER Diagram',
    isPinned: false,
    isDirty: false,
    state: { query: '' },
  },
  {
    id: 't_ma1',
    connectionId: 'c9',
    connectionName: 'MariaDB App',
    systemType: 'mariadb',
    contentType: 'sql-editor',
    title: 'articles · query',
    isPinned: false,
    isDirty: false,
    state: { query: 'SELECT * FROM articles LIMIT 100;' },
  },
  {
    id: 't_sl1',
    connectionId: 'c10',
    connectionName: 'Local SQLite',
    systemType: 'sqlite',
    contentType: 'sql-editor',
    title: 'attendance.db · SQL',
    isPinned: false,
    isDirty: false,
    state: { query: 'SELECT * FROM attendance LIMIT 50;' },
  },
]

const appState: Record<string, string> = { theme: 'dark', active_tab: 't1' }

// Stateful demo JetStream stream list so create/delete actually mutate it — a deleted
// stream must NOT reappear on refresh (mirrors the real backend). Reset per page load.
interface DemoNatsStream {
  name: string
  subjects: string[]
  retention: string
  storage: string
  messages: number
  bytes: number
  consumers: number
}
/** Databases dropped through the explorer this session — the demo backend is
 *  stateful so a drop really disappears from list_databases/list_schemas after
 *  the tree reloads (a no-op mock would look like the drop did nothing). */
const demoDroppedDbs = new Set<string>()
/** …and databases renamed through it (old name → new name), same reason. */
const demoRenamedDbs = new Map<string, string>()
/** Applies the session's drops + renames to a catalog listing. */
function demoDbState<T extends { name: string }>(xs: T[]): T[] {
  return xs
    .filter((x) => !demoDroppedDbs.has(x.name))
    .map((x) => (demoRenamedDbs.has(x.name) ? { ...x, name: demoRenamedDbs.get(x.name) as string } : x))
}
/** Schemas dropped / renamed through the explorer this session — same reason as the
 *  database sets above: the tree must really lose (or re-label) them on reload. */
const demoDroppedSchemas = new Set<string>()
const demoRenamedSchemas = new Map<string, string>()
/** …and schemas created through New Schema, so the tree really gains them. */
const demoCreatedSchemas = new Set<string>()
/** Tables / routines renamed through the Rename popup this session (last name
 *  part, old → new) — the tree must show the new name when it re-reads. */
const demoRenamedObjects = new Map<string, string>()
function demoObjectState<T extends { name: string }>(xs: T[]): T[] {
  return xs.map((x) => (demoRenamedObjects.has(x.name) ? { ...x, name: demoRenamedObjects.get(x.name) as string } : x))
}
function demoSchemaState<T extends { name: string }>(xs: T[]): T[] {
  const kept = xs
    .filter((x) => !demoDroppedSchemas.has(x.name))
    .map((x) => (demoRenamedSchemas.has(x.name) ? { ...x, name: demoRenamedSchemas.get(x.name) as string } : x))
  const extra = [...demoCreatedSchemas]
    .filter((n) => !demoDroppedSchemas.has(n) && !kept.some((k) => k.name === n))
    .map((n) => ({ ...(xs[0] as T), name: n, is_default: false }))
  return [...kept, ...extra]
}

const CREATE_SCHEMA_RE = /^\s*CREATE\s+SCHEMA\s+(?:IF\s+NOT\s+EXISTS\s+)?(\S+)/i

/** Unquotes an identifier the app emitted ("a" / `a` / [a]). */
const IDENT_PUNCT = new Set(['"', '`', '[', ']', ';'])
function demoIdent(raw: string): string {
  return [...raw.trim()].filter((c) => !IDENT_PUNCT.has(c)).join('')
}

// NATS core messaging (demo): one live subscription per connection, like the backend;
// a publish that matches it is delivered to the listeners, so Publish & subscribe works
// end to end in the browser demo.
export interface DemoNatsMsg {
  conn_id: string
  subject: string
  reply: string
  payload: string
}
const natsDemoSubs = new Map<string, string>()
const natsDemoListeners = new Set<(m: DemoNatsMsg) => void>()
export function natsDemoListen(cb: (m: DemoNatsMsg) => void): () => void {
  natsDemoListeners.add(cb)
  return () => natsDemoListeners.delete(cb)
}
// NATS object stores (demo): stateful, so creating and deleting shows in the list
const natsDemoObjects = new Map<string, { name: string; size: number; chunks: number }[]>([
  ['uploads', [
    { name: 'report-2026.pdf', size: 284512, chunks: 3 },
    { name: 'avatar.png', size: 10240, chunks: 1 },
  ]],
  ['backups', []],
])

let demoNatsStreams: DemoNatsStream[] = [
  { name: 'ORDERS', subjects: ['orders.eu', 'orders.us'], retention: 'Limits', storage: 'File', messages: 1240, bytes: 98304, consumers: 2 },
  { name: 'EVENTS', subjects: ['events.>'], retention: 'WorkQueue', storage: 'Memory', messages: 57, bytes: 8192, consumers: 1 },
  { name: 'INBOX', subjects: ['_INBOX.>'], retention: 'Limits', storage: 'Memory', messages: 240, bytes: 24576, consumers: 0 },
]

interface DemoKafkaPartition {
  id: number
  leader: number
  replicas: number[]
  isr: number[]
  low: number
  high: number
  lag: number
}
interface DemoKafkaTopic {
  name: string
  internal: boolean
  partitions: DemoKafkaPartition[]
}
/** demo Kafka state changed by the workspace: deleted groups, moved read positions,
 *  topic settings set on a topic (everything else reads as broker/default). */
const demoKafkaDeletedGroups = new Set<string>()
const demoKafkaCommits: Record<string, Record<string, number>> = {}
const demoKafkaTopicConfig: Record<string, Record<string, string>> = {
  payments: { 'retention.ms': '604800000', 'cleanup.policy': 'delete' },
}
const DEMO_KAFKA_T0 = 1_760_000_000_000

let demoKafkaTopics: DemoKafkaTopic[] = [
  {
    name: 'payments',
    internal: false,
    partitions: Array.from({ length: 3 }, (_, i) => ({ id: i, leader: (i % 3) + 1, replicas: [1, 2, 3], isr: [1, 2, 3], low: 0, high: 15200 + i * 100, lag: 15200 + i * 100 })),
  },
  {
    name: 'enrollment.events',
    internal: false,
    partitions: Array.from({ length: 2 }, (_, i) => ({ id: i, leader: (i % 3) + 1, replicas: [1, 2], isr: [1, 2], low: 40, high: 980 + i * 50, lag: 940 + i * 50 })),
  },
]

/**
 * Mock trả lời cho từng IPC command khi không có Tauri runtime.
 * Chỉ đủ cho render/visual — thao tác ghi là no-op.
 */
/**
 * e2e seam (demo/browser only, like `?lockKeys=1`): `?slowRedis=<ms>` makes the Redis
 * mocks answer after a delay so tests can observe in-flight indicators, which resolve
 * instantly otherwise. Never active in Tauri — demoInvoke isn't used there.
 */
function lagFor(param: string): number {
  if (typeof window === 'undefined') return 0
  const raw = new URLSearchParams(window.location.search).get(param)
  const ms = raw ? Number(raw) : 0
  return Number.isFinite(ms) && ms > 0 ? Math.min(ms, 2000) : 0
}

/** A seam that is on by its mere presence (`?hangIntrospect=1`). */
/** connections whose one-off simulated connect failure (`?connectFailOnce=`) was used */
const demoConnectFailedOnce = new Set<string>()
/** ids handed to new profiles saved from the connection form */
let demoNewConnSeq = 0

function hasParam(param: string): boolean {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).has(param)
}

function redisLagMs(): number {
  return lagFor('slowRedis')
}

/**
 * e2e seam (demo/browser only): `?connLost=1` makes the NEXT statement fail the
 * way a server-closed connection does — a `CONNECTION_LOST` QueryError, exactly
 * what the backend returns once it cannot heal the socket behind the user's back
 * (registry.rs). Reconnecting rearms nothing: the flag is consumed, so the run
 * after Reconnect succeeds, which is the whole flow a test needs to walk.
 */
let connLostArmed: boolean | null = null
function takeConnLost(): boolean {
  if (connLostArmed === null) {
    connLostArmed =
      typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('connLost')
  }
  if (!connLostArmed) return false
  connLostArmed = false
  return true
}

/** Introspection commands the completion depends on. `?slowIntrospect=<ms>` delays
 *  them so tests see what a real server looks like: columns arrive AFTER the
 *  keystroke that asked for them (the demo answers in a microtask otherwise, which
 *  hid the missing "refresh the popup once they land" step). */
/** `?slowConnect=<ms>` delays opening a connection, so tests can observe the
 *  "reconnecting / refreshing" indicators that a real handshake makes visible for
 *  hundreds of ms but the demo would otherwise resolve in a microtask. */
const SLOW_CONNECT = new Set(['connect', 'reconnect', 'list_connections'])

const SLOW_INTROSPECT = new Set([
  'list_columns',
  'list_indexes',
  'list_constraints',
  'list_partitions',
])

// `?bigSchema=<tables>&bigFns=<count>` makes the demo answer introspection with a
// production-sized catalog (thousands of tables / a pg_catalog-sized function
// list) so `tests/visual/editor-perf.spec.ts` can measure the editor's typing cost
// under realistic data. Same shape as the `?slowIntrospect` / `?slowRedis` seams:
// demo/browser only (ipc.ts routes to demoInvoke only when !IS_TAURI) and inert
// unless the query parameter is present.
let bigSchemaN: number | null = null
let bigFnsN: number | null = null
function bigParam(name: string): number {
  if (typeof window === 'undefined') return 0
  const v = Number(new URLSearchParams(window.location.search).get(name) ?? '0')
  return Number.isFinite(v) && v > 0 ? Math.min(v, 20000) : 0
}
function bigSchemaSize(): number {
  if (bigSchemaN === null) bigSchemaN = bigParam('bigSchema')
  return bigSchemaN
}
/** `?emptyTable=1` (demo/browser only): Open Data lands on a table that holds NO
 *  rows. The columns must still reach the grid — the drivers used to read the
 *  headers off the first row, so an empty table came back with `cols: []` and the
 *  viewer rendered nothing but the row-number gutter. Inert without the parameter. */
function emptyTableMode(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('emptyTable') === '1'
}
/** `?transferDemo=1` (demo/browser only): make the Data Transfer path deterministic
 *  — a plain `SELECT <cols> FROM <table> LIMIT n OFFSET k` returns a small fixed
 *  set on the first page and nothing after, so the paged read→insert loop ends and
 *  `SELECT count(*) AS n` reports the copied total. Inert without the parameter. */
function transferDemoMode(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('transferDemo') === '1'
}
/** `?compareDemo=1` (demo/browser only): the same `students` table on two
 *  connections holds drifting rows so Data Compare shows every bucket — Postgres
 *  (c1, source) has ids 1/2/3; Staging (c7, target) has 1 (same), 2 (one column
 *  changed) and 4 (target-only). Inert without the parameter. */
function compareDemoMode(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('compareDemo') === '1'
}
function compareDemoRows(args: Record<string, unknown> | undefined, sql: string): Record<string, unknown>[] | null {
  const m = /^\s*select\s+(.+?)\s+from\s+.+?students/i.exec(sql)
  if (!m || /count\s*\(/i.test(sql)) return null
  const offset = /offset\s+(\d+)/i.exec(sql)
  if (offset && Number(offset[1]) > 0) return [] // only one page of demo data
  const cols = m[1].split(',').map((c) => c.replace(/["`[\]]/g, '').trim())
  const base = String(args?.connId ?? '').split(/::|#/)[0]
  const src = [
    { id: 1, first_name: 'Ann', status: 'active', is_active: true, order: 1 },
    { id: 2, first_name: 'Bob', status: 'active', is_active: true, order: 2 },
    { id: 3, first_name: 'Cara', status: 'active', is_active: true, order: 3 },
  ]
  const tgt = [
    { id: 1, first_name: 'Ann', status: 'active', is_active: true, order: 1 }, // same
    { id: 2, first_name: 'Bobby', status: 'active', is_active: true, order: 2 }, // different
    { id: 4, first_name: 'Dan', status: 'active', is_active: true, order: 4 }, // target-only
  ]
  const data = base === 'c1' ? src : tgt
  return data.map((r) => Object.fromEntries(cols.map((c) => [c, (r as Record<string, unknown>)[c] ?? null])))
}
/** `?compareDrift=1` (demo/browser only): the Staging Postgres connection (c7)
 *  drifts from Postgres (c1) — a missing table, an extra table, changed/new/extra
 *  columns on students, a missing index and a changed function — so Schema Compare
 *  has every kind of difference to show. Inert without the parameter. */
function compareDrift(args?: Record<string, unknown>): boolean {
  if (typeof window === 'undefined') return false
  if (new URLSearchParams(window.location.search).get('compareDrift') !== '1') return false
  return String(args?.connId ?? '').split(/::|#/)[0] === 'c7'
}
/** Staging under `?compareDrift=1`: no `schedule`, an extra `audit_log`. */
function driftTables<T extends { name: string }>(args: Record<string, unknown> | undefined, list: T[]): T[] {
  if (!compareDrift(args)) return list
  return [...list.filter((t) => t.name !== 'schedule'), { ...list[0], name: 'audit_log', row_estimate: 90210 }]
}
/** `?indexesFail=1` (demo/browser only): index introspection errors, the way a
 *  locked-down server does. An empty list and a failed query used to look identical
 *  in the tree (the node simply vanished), so the tree has to keep showing Indexes
 *  and say WHY it is empty. Inert without the parameter. */
function indexesFail(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('indexesFail') === '1'
}
/** `?dbInUse=<n>` (demo/browser only): every database is held by n OTHER sessions,
 *  the way a server with connected clients refuses DROP DATABASE. Killing them
 *  (kill_session) really removes them, so the drop then succeeds. `?dbInUseRespawn=1`
 *  makes them come back once after the first kill — a pool reconnecting. */
function dbInUseCount(): number {
  if (typeof window === 'undefined') return 0
  const v = Number(new URLSearchParams(window.location.search).get('dbInUse') ?? '0')
  return Number.isFinite(v) && v > 0 ? Math.min(v, 20) : 0
}
const demoKilledPids = new Set<number>()
let demoRespawned = false
function demoDbSessions(db: string): Record<string, unknown>[] {
  const n = dbInUseCount()
  const base = 5100 + [...db].reduce((a, c) => a + c.charCodeAt(0), 0) % 100 * 10
  const out: Record<string, unknown>[] = []
  for (let i = 0; i < n; i++) {
    const pid = base + i
    if (demoKilledPids.has(pid)) continue
    out.push({
      pid,
      username: i === 0 ? 'app_rw' : 'report',
      client: `10.0.7.${20 + i}`,
      program: i === 0 ? 'api-server' : 'metabase',
      state: i === 0 ? 'idle in transaction' : 'idle',
      started: '2026-10-15 08:0' + i + ':00',
      query: i === 0 ? 'UPDATE orders SET status = 2 WHERE id = 7' : 'SELECT count(*) FROM orders',
      holds_lock: i === 0 ? 1 : 0,
    })
  }
  return out
}
function demoInUseError(system: string, db: string): Record<string, unknown> {
  const message =
    system === 'mysql' || system === 'mariadb'
      ? 'Lock wait timeout exceeded; try restarting transaction'
      : system === 'mssql'
        ? `Cannot drop database "${db}" because it is currently in use.`
        : system === 'oracle'
          ? 'ORA-01940: cannot drop a user who is currently connected'
          : `database "${db}" is being accessed by other users`
  return { system, code: system === 'postgres' ? '55006' : system === 'mssql' ? '3702' : undefined, message, severity: 'error', raw: message }
}

/** Test seam (demo/browser only): pretend the SERVER gained an object while the app
 *  was showing the old tree. `window.__demoExtraTable` / `__demoExtraSchema` are set
 *  mid-test, so a Refresh has something new to discover — otherwise a re-read is
 *  indistinguishable from doing nothing. No effect in Tauri (demoInvoke is unused). */
function extraName(key: '__demoExtraTable' | '__demoExtraSchema' | '__demoExtraIndex'): string {
  if (typeof window === 'undefined') return ''
  return String((window as unknown as Record<string, unknown>)[key] ?? '')
}

function bigFnsSize(): number {
  if (bigFnsN === null) bigFnsN = bigParam('bigFns')
  return bigFnsN
}

/** Rows of the demo `profiles` table — an editable Query Editor result. */
const demoProfiles: { id: number; display_name: string; settings: unknown; last_login: string | null }[] = [
  { id: 1, display_name: 'An', settings: { theme: 'dark', alerts: true }, last_login: '2026-06-30T10:23:14+00:00' },
  { id: 2, display_name: 'Binh', settings: { theme: 'light', alerts: false }, last_login: null },
]

export function demoInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  // Test observability (demo/browser only): count IPC calls per command so e2e can
  // assert that actions like Refresh actually re-hit the backend. No effect in Tauri.
  if (typeof window !== 'undefined') {
    const w = window as unknown as {
      __ipcCalls?: Record<string, number>
      __ipcAttach?: string[]
      __ipcConns?: Record<string, string[]>
      __ipcLastSql?: string
      __ipcSqlLog?: string[]
    }
    w.__ipcCalls = w.__ipcCalls ?? {}
    w.__ipcCalls[cmd] = (w.__ipcCalls[cmd] ?? 0) + 1
    // …plus WHICH connection each introspection call ran on, so a test can tell a
    // refresh of the base tree from a refresh of an attached database ({id}::db).
    if (typeof args?.connId === 'string') {
      w.__ipcConns = w.__ipcConns ?? {}
      w.__ipcConns[cmd] = [...(w.__ipcConns[cmd] ?? []), args.connId as string]
    }
    // …and the last statement text, so a test can assert WHAT was executed.
    if (cmd === 'exec_statement' && typeof args?.sql === 'string') {
      w.__ipcLastSql = args.sql as string
      w.__ipcSqlLog = [...(w.__ipcSqlLog ?? []), args.sql as string].slice(-200)
    }
    // attach_database also records WHICH connection+database was attached: a
    // sub-connection is only correct when it derives from the selected connection.
    if (cmd === 'attach_database') {
      w.__ipcAttach = w.__ipcAttach ?? []
      w.__ipcAttach.push(`${String(args?.connId ?? '')}:${String(args?.database ?? '')}`)
    }
  }
  const lag = cmd.startsWith('redis_')
    ? redisLagMs()
    : SLOW_INTROSPECT.has(cmd)
      ? // `?hangIntrospect=1`: the call does not come back for a minute — a catalog
        // query on a slow server. Nothing may wait on it (Stop, Cancel, other work).
        hasParam('hangIntrospect')
        ? 60_000
        : lagFor('slowIntrospect')
      : SLOW_CONNECT.has(cmd)
        ? lagFor('slowConnect')
        : 0
  const ok = (v: unknown): Promise<T> =>
    lag > 0 ? new Promise<T>((r) => setTimeout(() => r(v as T), lag)) : Promise.resolve(v as T)
  // RabbitMQ commands are served by their own stateful mock (rabbitmq/demo.ts).
  if (cmd.startsWith('rabbit_')) {
    try {
      return ok(rabbitDemo(cmd, args ?? {}))
    } catch (e) {
      return Promise.reject(String((e as Error).message ?? e))
    }
  }
  // Elasticsearch commands are served by a stateful in-memory cluster (elastic/demo.ts).
  if (cmd.startsWith('es_')) {
    try {
      // OpenSearch demo (`?opensearch=1`): its plugin APIs first, the shared cluster for the rest
      if (isOsDemo(args)) {
        const r = osDemo(cmd, args ?? {})
        if (r !== undefined) return ok(r)
      }
      if (cmd === 'es_server_info') return ok({ flavor: 'elasticsearch', version: '8.15.3', label: 'Elasticsearch 8.15.3' })
      return ok(esDemo(cmd, args ?? {}))
    } catch (e) {
      return Promise.reject(String((e as Error).message ?? e))
    }
  }
  // Export / Import Connections — sealed files work like the backend's.
  {
    const t = transferDemo(cmd, args ?? {}, DEMO_PROFILES)
    if (t !== undefined) return t as Promise<T>
  }
  // MCP server config/status/audit (no real server in the browser).
  if (cmd.startsWith('mcp_')) {
    const m = mcpDemo(cmd, args ?? {}, DEMO_PROFILES)
    if (m !== undefined) return m as Promise<T>
  }
  // Backup & Restore (every engine) — its own mock with the backend's shapes.
  {
    const b = backupDemo(cmd, args ?? {})
    if (b !== undefined) return ok(b)
  }
  // DuckDB (opt-in `?duckdb=1`): database/schema/macro shape of an embedded file.
  if (duckDemoEnabled() && isDuckConn(args?.connId)) {
    const r = duckDemo(cmd, args ?? {})
    if (r !== undefined) return ok(r)
  }
  // stream-workspace:redis — Redis commands come from a stateful mock (redis/demo.ts)
  // so the Browser's edit / TTL / delete / flush change what the next read returns.
  if (cmd.startsWith('redis_')) {
    try {
      const r = redisDemo(cmd, args ?? {})
      if (r !== undefined) return ok(r)
    } catch (e) {
      return Promise.reject(String((e as Error).message ?? e))
    }
  }
  // FerretDB / Amazon DocumentDB (mongo/flavor-demo.ts) — only what differs from MongoDB
  if (cmd.startsWith('mongo_')) {
    try {
      const r = mongoFlavorDemo(cmd, args ?? {})
      if (r !== undefined) return ok(r)
    } catch (e) {
      return Promise.reject(String((e as Error).message ?? e))
    }
  }
  // Redpanda Admin API + Kafka ACLs (redpanda/demo.ts); the rest of Kafka stays shared
  if (cmd.startsWith('redpanda_') || cmd.startsWith('kafka_') && cmd.includes('acl')) {
    try {
      const r = redpandaDemo(cmd, args ?? {})
      if (r !== undefined) return ok(r)
    } catch (e) {
      return Promise.reject(String((e as Error).message ?? e))
    }
  }
  switch (cmd) {
    case 'list_connections':
      // The demo RabbitMQ / DuckDB connections are opt-in (`?rabbitmq=1`,
      // `?duckdb=1`): every other spec relies on the connection list as it is.
      return ok([
        ...DEMO_PROFILES,
        ...(rabbitDemoEnabled()
          ? [
              conn('rmq1', 'RabbitMQ', 'rabbitmq', '10.0.9.4', 15672, '/', 'studio', 'Messaging', 'development', {
                connected: true,
                latency_ms: 4,
              }),
            ]
          : []),
        ...(esDemoEnabled()
          ? [
              conn(ES_DEMO_ID, 'Elasticsearch', 'elasticsearch', '10.0.12.7', 9200, '', 'elastic', 'Search', 'development', {
                connected: true,
                latency_ms: 6,
                mssql_auth: 'basic',
              }),
            ]
          : []),
        ...(duckDemoEnabled()
          ? [
              conn(DUCK_DEMO_ID, 'Warehouse DuckDB', 'duckdb', '', 0, '', '', 'Embedded', 'local', {
                sqlite_path: '/data/warehouse.duckdb',
                connected: true,
                latency_ms: 1,
                has_password: false,
              }),
            ]
          : []),
        // OpenSearch = a flavor of the Elasticsearch engine (SPEC-OPENSEARCH.md), opt-in `?opensearch=1`
        ...(osDemoEnabled()
          ? [
              conn(OS_DEMO_ID, 'Search OpenSearch', 'elasticsearch', '10.0.14.3', 9200, '', 'admin', 'Search', 'production', {
                connected: true,
                latency_ms: 5,
                mssql_auth: 'basic',
                cassandra_flavor: 'opensearch',
              }),
            ]
          : []),
        // Valkey = a flavor of the Redis engine (SPEC-VALKEY.md), opt-in `?valkey=1`
        ...(valkeyDemoEnabled()
          ? [
              conn(VALKEY_DEMO_ID, 'Session Valkey', 'redis', '10.0.6.12', 6379, '0', '', 'Cache', 'production', {
                connected: !valkeyDemoUndetected(),
                latency_ms: 2,
                cassandra_flavor: valkeyDemoUndetected() ? '' : 'valkey',
              }),
            ]
          : []),
        // ScyllaDB = a flavor of the Cassandra engine (SPEC-SCYLLADB.md), opt-in `?scylla=1`
        ...(scyllaDemoEnabled()
          ? [
              conn(SCYLLA_DEMO_ID, 'Orders ScyllaDB', 'cassandra', '10.0.5.9', 9042, 'campus_ks', 'scylla', 'Wide Column', 'production', {
                connected: true,
                latency_ms: 3,
                cassandra_flavor: 'scylla',
              }),
            ]
          : []),
        // Redpanda = a flavor of the Kafka engine (SPEC-REDPANDA.md), opt-in `?redpanda=1`
        ...(redpandaDemoEnabled()
          ? [
              conn(RP_DEMO_ID, 'Orders Redpanda', 'kafka', 'redpanda-0', 9092, '', 'admin', 'Streaming', 'production', {
                connected: true,
                latency_ms: 4,
                cassandra_flavor: 'redpanda',
              }),
            ]
          : []),
        // FerretDB / Amazon DocumentDB = flavors of the MongoDB engine (SPEC-FERRETDB-DOCUMENTDB.md)
        ...(ferretDemoEnabled()
          ? [conn(FERRET_DEMO_ID, 'Catalog FerretDB', 'mongodb', '10.0.6.30', 27017, 'app', 'app', 'Document', 'production', { connected: true, latency_ms: 3, cassandra_flavor: 'ferretdb' })]
          : []),
        ...(docdbDemoEnabled()
          ? [conn(DOCDB_DEMO_ID, 'Orders DocumentDB', 'mongodb', 'orders.cluster-c1abc.us-east-1.docdb.amazonaws.com', 27017, 'app', 'admin', 'Document', 'production', { connected: true, latency_ms: 21, ssl: true, cassandra_flavor: 'documentdb' })]
          : []),
      ])
    case 'load_tabs':
      // ?noTabs=1 (demo only): start with no open tabs — used for the README screenshots
      return ok(new URLSearchParams(globalThis.location?.search ?? '').has('noTabs') ? [] : DEMO_TABS)
    case 'get_app_state':
      return ok(appState[(args?.key as string) ?? ''] ?? null)
    case 'set_app_state':
    case 'save_tabs':
    case 'delete_connection':
    case 'disconnect':
      return ok(null)
    case 'connect':
    case 'reconnect': {
      // `?connectFail=<id>` makes every attempt on that connection fail;
      // `?connectFailOnce=<id>` only the first one (so Retry can succeed).
      // `?connectFailMsg=` sets the driver text (default: connection refused).
      const id = String(args?.id ?? '')
      const qs = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search)
      const always = qs?.get('connectFail') === id
      const once = qs?.get('connectFailOnce') === id && !demoConnectFailedOnce.has(id)
      if (id && (always || once)) {
        demoConnectFailedOnce.add(id)
        const msg = qs?.get('connectFailMsg') || 'driver error: Connection refused (os error 10061)'
        return new Promise<T>((_, rej) => setTimeout(() => rej(msg), lag))
      }
      return ok(12)
    }
    case 'ping_connection':
      return ok(true)
    case 'test_connection':
      return ok({ ok: true, latency_ms: 12, server_version: 'demo' })
    case 'cancel_test':
      return ok(null)
    case 'save_connection': {
      // like the backend: a new profile (empty id) gets an id when it is saved
      const p = (args?.draft as { profile: ProfilePublic })?.profile
      return ok(p && !p.id ? { ...p, id: `demo-new-${++demoNewConnSeq}`, connected: false } : p)
    }
    case 'quick_connect': {
      const p = (args?.draft as { profile: ProfilePublic })?.profile
      return ok({ ...p, id: `quick-demo-${p?.name ?? ''}`, connected: true, latency_ms: 7, has_password: false })
    }
    case 'duplicate_connection':
      return ok({ ...DEMO_PROFILES[0], id: 'copy', name: 'Copy' })
    case 'list_databases':
      return ok(
        demoDbState([
          { name: 'app', current: true },
          { name: 'analytics', current: false },
          { name: 'postgres', current: false },
        ]),
      )
    case 'open_database': {
      const db = String(args?.database ?? 'db')
      const base = DEMO_PROFILES[0]
      return ok({ ...base, id: `quick-demo-db-${db}`, name: `${base.name} · ${db}`, database: db, connected: true, latency_ms: 7, has_password: false })
    }
    case 'attach_database': {
      const db = String(args?.database ?? 'db')
      const cid = String(args?.connId ?? '')
      // current database ('app' in the demo list) → same connection; else sub-id
      return ok(db === 'app' ? cid : `${cid}::${db}`)
    }
    case 'open_tab_connection': {
      const cid = String(args?.connId ?? '')
      const tabId = String(args?.tabId ?? '')
      return ok(`${cid}#tab-${tabId}`)
    }
    case 'close_tab_connection':
      return ok(null)
    case 'list_schemas': {
      // A dropped database is gone for schema-as-database engines too (their
      // "schemas" ARE databases), so the tree must stop listing it after a drop.
      // Per-database schemas differ: a sub-connection to another database
      // ({cid}::{db}) exposes that database's own schemas. Used by the PG Grant
      // wizard to load schemas for the selected databases.
      const schemaConn = String(args?.connId ?? '')
      if (schemaConn.endsWith('::analytics'))
        return ok(demoSchemaState(demoDbState([{ name: 'public', is_default: true }, { name: 'reporting', is_default: false }])))
      const baseSchemas = [{ name: 'public', is_default: true }]
      const extraSchema = extraName('__demoExtraSchema')
      if (extraSchema) baseSchemas.push({ name: extraSchema, is_default: false })
      return ok(demoSchemaState(demoDbState(baseSchemas)))
    }
    case 'list_tables': {
      // perf-gate seam (see the bigSchema comment above): a production-sized table list
      if (bigSchemaSize() > 0)
        return ok(
          Array.from({ length: bigSchemaSize() }, (_, i) => ({
            name: `tbl_${i}`,
            kind: 'table',
            row_estimate: 100 + i,
            locked: false,
            engine: 'MergeTree',
            data_length: 8192,
          })),
        )
      // A non-default schema owns DIFFERENT tables — so tests can tell which schema
      // the completion is anchored to (picking a schema must repoint suggestions).
      if (String(args?.schema ?? '') === 'reporting')
        return ok([
          { name: 'report_daily', kind: 'table', row_estimate: 90, locked: false, engine: 'MergeTree', data_length: 8192 },
          { name: 'report_monthly', kind: 'table', row_estimate: 12, locked: false, engine: 'MergeTree', data_length: 4096 },
        ])
      return ok(demoObjectState(driftTables(args, [
        { name: 'students', kind: 'table', row_estimate: 3842, locked: false, engine: 'MergeTree', data_length: 1114112 },
        { name: 'courses', kind: 'table', row_estimate: 214, locked: false, engine: 'ReplacingMergeTree', data_length: 65536 },
        { name: 'enrollments', kind: 'table', row_estimate: 12480, locked: false, engine: 'MergeTree', data_length: 3686400, is_partitioned: true },
        // A PG partition is a real table: the list carries it (autocomplete, Generate
        // Scripts, Schema Compare read this), the tree/Objects tab hide it under its parent.
        { name: 'enrollments_2024', kind: 'table', row_estimate: 4120, locked: false, partition_of: 'enrollments', data_length: 1245184 },
        // reserved/keyword-named tables — autocomplete must quote them per dialect.
        // `schedule` is a keyword only in MySQL/MariaDB; `order` is reserved in
        // every engine (PG/SQLite "order", MySQL/MariaDB/CH `order`, MSSQL [order]).
        { name: 'schedule', kind: 'table', row_estimate: 168, locked: false, engine: 'MergeTree', data_length: 16384 },
        { name: 'order', kind: 'table', row_estimate: 920, locked: false, engine: 'MergeTree', data_length: 327680 },
        { name: 'vw_active_students', kind: 'view', row_estimate: null, locked: false, engine: 'MaterializedView' },
        { name: 'vw_recent_enrollments', kind: 'view', row_estimate: null, locked: false, engine: 'View' },
        // seam: an object that appeared on the server after the tree was drawn
        ...(extraName('__demoExtraTable')
          ? [{ name: extraName('__demoExtraTable'), kind: 'table', row_estimate: 1, locked: false, engine: 'MergeTree', data_length: 8192 }]
          : []),
      ])))
    }
    case 'list_columns': {
      // perf-gate seam: 30 columns for every synthetic table
      if (bigSchemaSize() > 0 && String(args?.table ?? '').startsWith('tbl_'))
        return ok(
          Array.from({ length: 30 }, (_, c) => ({
            name: c === 0 ? 'id' : c === 1 ? 'order' : `col_${c}`,
            data_type: 'varchar(80)',
            nullable: true,
            default: null,
            is_pk: c === 0,
            is_fk: false,
          })),
        )
      // Table-aware columns so the ER diagram shows real PK↔FK relationships:
      // enrollments holds FKs (student_id, course_id) referencing students.id /
      // courses.id. Other tables keep the generic demo shape.
      const colTable = String(args?.table ?? '')
      if (colTable === 'enrollments' || colTable.startsWith('enrollments_'))
        return ok([
          { name: 'id', data_type: 'int4', nullable: false, default: null, is_pk: true, is_fk: false, auto_increment: true },
          { name: 'student_id', data_type: 'int4', nullable: false, default: null, is_pk: false, is_fk: true },
          { name: 'course_id', data_type: 'int4', nullable: false, default: null, is_pk: false, is_fk: true },
          { name: 'grade', data_type: 'varchar(2)', nullable: true, default: null, is_pk: false, is_fk: false },
          { name: 'enrolled_on', data_type: 'date', nullable: false, default: null, is_pk: false, is_fk: false },
        ])
      if (colTable === 'courses')
        return ok([
          { name: 'id', data_type: 'int4', nullable: false, default: null, is_pk: true, is_fk: false, auto_increment: true },
          { name: 'code', data_type: 'varchar(12)', nullable: false, default: null, is_pk: false, is_fk: false },
          { name: 'title', data_type: 'varchar(120)', nullable: false, default: null, is_pk: false, is_fk: false },
          { name: 'credits', data_type: 'int4', nullable: false, default: null, is_pk: false, is_fk: false },
          { name: 'department', data_type: 'varchar(60)', nullable: true, default: null, is_pk: false, is_fk: false },
        ])
      if (colTable === 'profiles')
        return ok([
          { name: 'id', data_type: 'int4', nullable: false, default: null, is_pk: true, is_fk: false },
          { name: 'display_name', data_type: 'varchar(80)', nullable: false, default: null, is_pk: false, is_fk: false },
          { name: 'settings', data_type: 'jsonb', nullable: true, default: null, is_pk: false, is_fk: false },
          { name: 'last_login', data_type: 'timestamptz', nullable: true, default: null, is_pk: false, is_fk: false },
        ])
      if (compareDrift(args) && colTable === 'students')
        return ok([
          { name: 'id', data_type: 'int4', nullable: false, default: null, is_pk: true, is_fk: false, auto_increment: true },
          { name: 'first_name', data_type: 'varchar(80)', nullable: false, default: null, is_pk: false, is_fk: false },
          { name: 'status', data_type: 'varchar(10)', nullable: true, default: null, is_pk: false, is_fk: false },
          { name: 'order', data_type: 'int4', nullable: true, default: null, is_pk: false, is_fk: false },
          { name: 'legacy_code', data_type: 'char(4)', nullable: true, default: null, is_pk: false, is_fk: false },
        ])
      return ok([
        // identity PK — Generate Test Data excludes auto-increment columns by default
        { name: 'id', data_type: 'int4', nullable: false, default: null, is_pk: true, is_fk: false, auto_increment: true },
        { name: 'first_name', data_type: 'varchar(80)', nullable: false, default: null, is_pk: false, is_fk: false },
        { name: 'status', data_type: 'varchar(20)', nullable: true, default: null, is_pk: false, is_fk: false },
        { name: 'is_active', data_type: 'bool', nullable: false, default: null, is_pk: false, is_fk: false },
        // reserved-word column name — autocomplete must insert it quoted
        { name: 'order', data_type: 'int4', nullable: true, default: null, is_pk: false, is_fk: false },
      ])
    }
    case 'index_definition': {
      // Real index DDL (demo): shows INCLUDE + partial WHERE that a column-only
      // reconstruction would miss.
      const nm = String(args?.name ?? 'idx')
      const sch = String(args?.schema ?? 'public')
      const tbl = String(args?.table ?? 'students')
      return ok(
        `CREATE UNIQUE INDEX ${nm} ON ${sch}.${tbl} USING btree (email) INCLUDE (first_name) WHERE deleted_at IS NULL;`,
      )
    }
    case 'scan_indexes':
      return ok({
        system: 'postgres',
        scope: 'public',
        indexes: [
          // seam: an index that appeared on the server after the tree was drawn
          ...(extraName('__demoExtraIndex')
            ? [{ name: extraName('__demoExtraIndex'), table: 'students', columns: ['email'], index_type: 'BTREE', unique: false, primary: false, size_bytes: 8192, usage: 0, valid: true, flags: [] }]
            : []),
          { name: 'students_pkey', table: 'students', columns: ['id'], index_type: 'BTREE', unique: true, primary: true, size_bytes: 16384, usage: 89231, valid: true, flags: [] },
          { name: 'idx_students_email', table: 'students', columns: ['email'], index_type: 'BTREE', unique: true, primary: false, size_bytes: 24576, usage: 4210, valid: true, flags: [] },
          { name: 'idx_students_name', table: 'students', columns: ['last_name'], index_type: 'BTREE', unique: false, primary: false, size_bytes: 32768, usage: 0, valid: true, flags: ['unused'] },
          { name: 'idx_enroll_sc', table: 'enrollments', columns: ['student_id', 'course_id'], index_type: 'BTREE', unique: false, primary: false, size_bytes: 49152, usage: 1200, valid: true, flags: [] },
          { name: 'idx_enroll_s', table: 'enrollments', columns: ['student_id'], index_type: 'BTREE', unique: false, primary: false, size_bytes: 40960, usage: 33, valid: true, flags: ['redundant'] },
        ],
        summary: { total: 5, total_size_bytes: 163840, unused: 1, redundant: 1, fragmented: 0, invalid: 0 },
        suggestions: [
          { table: 'enrollments', columns: [], reason: '840 seq scans (12 index scans), avg 5200 rows/scan read over ~12480 rows — consider adding an index on the filter column' },
        ],
      })
    case 'admin_view': {
      const view = String(args?.view ?? 'sessions')
      if (view === 'users')
        return ok({ cols: [['role', 'text'], ['is_superuser', 'bool'], ['can_login', 'bool']], rows: [
          { role: 'postgres', is_superuser: true, can_login: true },
          { role: 'app_ro', is_superuser: false, can_login: true },
        ], total: 2 })
      if (view === 'extensions')
        return ok({ cols: [['name', 'text'], ['default_version', 'text'], ['installed_version', 'text']], rows: [
          { name: 'plpgsql', default_version: '1.0', installed_version: '1.0' },
          { name: 'citext', default_version: '1.6', installed_version: null },
        ], total: 2 })
      if (view === 'locks')
        return ok({ cols: [['pid', 'int4'], ['locktype', 'text'], ['mode', 'text'], ['granted', 'bool']], rows: [
          { pid: 4821, locktype: 'relation', mode: 'AccessShareLock', granted: true },
        ], total: 1 })
      if (view === 'agent_jobs')
        return ok({ cols: [['name', 'text'], ['enabled', 'bit'], ['category', 'text']], rows: [
          { name: 'nightly_reindex', enabled: true, category: 'Maintenance' },
        ], total: 1 })
      if (view === 'query_store')
        return ok({ cols: [['query_id', 'int'], ['query_text', 'text'], ['count_executions', 'int'], ['avg_ms', 'decimal']], rows: [
          { query_id: 7, query_text: 'SELECT * FROM exams WHERE score > @p', count_executions: 1240, avg_ms: 18.42 },
        ], total: 1 })
      if (view === 'availability_groups')
        return ok({ cols: [['name', 'text'], ['role', 'text'], ['sync_health', 'text']], rows: [], total: 0 })
      if (view === 'memory')
        return ok({ cols: [['metric', 'text'], ['value', 'text']], rows: [
          { metric: 'used_memory', value: '2097152' },
          { metric: 'used_memory_human', value: '2.00M' },
          { metric: 'maxmemory_policy', value: 'noeviction' },
        ], total: 3 })
      // Session Monitor — SQL engines return the shared shape (commands/admin.rs
      // SESSION_COLUMNS); MongoDB keeps its own currentOp shape (generic table).
      {
        const avCid = String(args?.connId ?? '').split('::')[0].split('#')[0]
        const avSys = DEMO_PROFILES.find((p) => p.id === avCid)?.system ?? 'postgres'
        if (avSys === 'mongodb')
          return ok({ cols: [['pid', 'int4'], ['username', 'text'], ['database', 'text'], ['state', 'text'], ['query', 'text']], rows: [
            { pid: 4821, username: 'app_ro', database: 'sis_prod', state: 'active', query: 'db.students.find({})' },
          ], total: 1 })
        const S = (o: Record<string, unknown>): Record<string, unknown> => ({ client: '10.0.1.20', application: 'svc-api', wait_type: '', wait_event: '', kind: 'client', query_ms: null, state_ms: 12_000, is_self: 0, query: '', ...o })
        const all = [
          S({ pid: 4821, username: 'app_ro', database: 'sis_prod', state: 'active', query_ms: 95_000, state_ms: 95_000, query: 'SELECT s.id, s.first_name, count(e.*) AS enrolments\nFROM students s JOIN enrollments e ON e.student_id = s.id\nGROUP BY s.id, s.first_name ORDER BY enrolments DESC' }),
          S({ pid: 4830, username: 'billing', database: 'payment', state: 'active', wait_type: 'Lock', wait_event: 'transactionid', query_ms: 14_000, query: "UPDATE invoices SET status = 'paid' WHERE id = $1" }),
          S({ pid: 4844, username: 'erplite', database: 'erplite', state: 'idle in transaction', wait_type: 'Client', wait_event: 'ClientRead', state_ms: 420_000, query: 'COMMIT' }),
          S({ pid: 4850, username: 'app_ro', database: 'sis_prod', state: 'idle', wait_type: 'Client', wait_event: 'ClientRead', state_ms: 61_000, query: 'SELECT 1' }),
          S({ pid: 4851, username: 'postgres', database: 'postgres', state: 'active', application: 'Database Studio', client: 'local', query_ms: 2, is_self: 1, query: 'SELECT pid, usename AS username FROM pg_stat_activity' }),
          S({ pid: 44, username: '', database: '', client: '', application: '', state: '', wait_type: 'Activity', wait_event: 'CheckpointerMain', kind: 'background', state_ms: null }),
          S({ pid: 45, username: '', database: '', client: '', application: '', state: '', wait_type: 'Activity', wait_event: 'WalWriterMain', kind: 'background', state_ms: null }),
        ].filter((r) => !demoKilledPids.has(r.pid as number))
        return ok({
          cols: [['pid', 'int4'], ['username', 'text'], ['database', 'text'], ['client', 'text'], ['application', 'text'], ['state', 'text'], ['wait_type', 'text'], ['wait_event', 'text'], ['kind', 'text'], ['query_ms', 'int8'], ['state_ms', 'int8'], ['is_self', 'int4'], ['query', 'text']],
          rows: all,
          total: all.length,
        })
      }
    }
    case 'kill_session': {
      const pid = Number(args?.pid)
      // which signal was sent ('cancel' leaves the session) — for e2e
      if (typeof window !== 'undefined') (window as unknown as { __ipcLastKill?: string }).__ipcLastKill = `${String(args?.mode ?? 'terminate')}:${pid}`
      if (args?.mode === 'cancel') return ok(null)
      if (Number.isFinite(pid)) demoKilledPids.add(pid)
      // a pool reconnecting: the killed sessions come back once
      if (!demoRespawned && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('dbInUseRespawn') === '1') {
        demoRespawned = true
        queueMicrotask(() => demoKilledPids.clear())
      }
      return ok(null)
    }
    case 'database_sessions':
      return ok((() => {
        const rows = demoDbSessions(String(args?.database ?? ''))
        return {
          cols: [['pid', 'int4'], ['username', 'text'], ['client', 'text'], ['program', 'text'], ['state', 'text'], ['started', 'text'], ['query', 'text'], ['holds_lock', 'int4']],
          rows,
          total: rows.length,
        }
      })())
    case 'drop_database': {
      const stmt = String(args?.statement ?? '')
      if (typeof window !== 'undefined') (window as unknown as { __ipcLastSql?: string }).__ipcLastSql = stmt
      const m = stmt.match(/^\s*DROP\s+(?:DATABASE|USER)\s+(?:IF\s+EXISTS\s+)?(\S+)/i)
      const name = (m?.[1] ?? '').replace(/[`"\[\];]/g, '').trim()
      const dCid = String(args?.connId ?? '').split('::')[0].split('#')[0]
      const dSys = DEMO_PROFILES.find((pr) => pr.id === dCid)?.system ?? 'postgres'
      if (demoDbSessions(name).length) return ok({ dropped: false, in_use: true, error: demoInUseError(dSys, name) })
      if (name) demoDroppedDbs.add(name)
      return ok({ dropped: true, in_use: false })
    }
    case 'users_view': {
      // User Manager — fixture roles/users/grants per view so the per-engine
      // managers render in the browser/e2e (no real server). View names are
      // shared across engines (e.g. 'users', 'roles'), so resolve the engine
      // from the connection to return the right shape.
      const view = String(args?.view ?? 'roles')
      const uvCid = String(args?.connId ?? '').split('::')[0].split('#')[0]
      const uvSys = DEMO_PROFILES.find((p) => p.id === uvCid)?.system ?? 'postgres'
      // ClickHouse-specific shapes (name/storage) for the shared view names.
      if (uvSys === 'clickhouse') {
        if (view === 'users')
          return ok({ cols: [['name', 'text'], ['storage', 'text'], ['auth_type', 'text'], ['default_database', 'text'], ['default_roles', 'text']], rows: [
            { name: 'default', storage: 'users.xml', auth_type: 'sha256_password', default_database: '', default_roles: '[]' },
            { name: 'app', storage: 'local_directory', auth_type: 'sha256_password', default_database: 'analytics', default_roles: '[]' },
          ], total: 2 })
        if (view === 'roles')
          return ok({ cols: [['name', 'text'], ['storage', 'text']], rows: [{ name: 'readers', storage: 'local_directory' }, { name: 'writers', storage: 'local_directory' }], total: 2 })
        if (view === 'grants')
          return ok({ cols: [['user', 'text'], ['role', 'text'], ['access_type', 'text'], ['database', 'text'], ['table', 'text'], ['column', 'text'], ['is_partial_revoke', 'bool'], ['grant_option', 'bool']], rows: [
            { user: 'app', role: '', access_type: 'SELECT', database: 'analytics', table: '', column: '', is_partial_revoke: false, grant_option: false },
          ], total: 1 })
        if (view === 'role_grants')
          return ok({ cols: [['user', 'text'], ['role', 'text'], ['granted_role_name', 'text'], ['with_admin_option', 'bool']], rows: [], total: 0 })
        if (view === 'can_manage')
          return ok({ cols: [['can_manage', 'bool']], rows: [{ can_manage: true }], total: 1 })
        return ok({ cols: [] as [string, string][], rows: [] as Record<string, unknown>[], total: 0 })
      }
      // Oracle-specific shapes (name uppercased, DBA_* aliases).
      if (uvSys === 'oracle') {
        if (view === 'users')
          return ok({ cols: [['name', 'text'], ['status', 'text'], ['tablespace', 'text'], ['profile', 'text'], ['created', 'text'], ['expires', 'text']], rows: [
            { name: 'SYSTEM', status: 'OPEN', tablespace: 'SYSTEM', profile: 'DEFAULT', created: '2026-01-01', expires: '' },
            { name: 'APP_USER', status: 'OPEN', tablespace: 'USERS', profile: 'DEFAULT', created: '2026-02-01', expires: '' },
            { name: 'OLD_SVC', status: 'LOCKED', tablespace: 'USERS', profile: 'DEFAULT', created: '2026-01-15', expires: '' },
          ], total: 3 })
        if (view === 'roles')
          return ok({ cols: [['name', 'text'], ['auth_type', 'text']], rows: [
            { name: 'CONNECT', auth_type: 'NONE' }, { name: 'RESOURCE', auth_type: 'NONE' }, { name: 'APP_READ_ROLE', auth_type: 'NONE' },
          ], total: 3 })
        if (view === 'role_privs')
          return ok({ cols: [['grantee', 'text'], ['role', 'text'], ['admin_option', 'text'], ['default_role', 'text']], rows: [
            { grantee: 'APP_USER', role: 'CONNECT', admin_option: 'NO', default_role: 'YES' },
          ], total: 1 })
        if (view === 'sys_privs')
          return ok({ cols: [['grantee', 'text'], ['privilege', 'text'], ['admin_option', 'text']], rows: [
            { grantee: 'APP_USER', privilege: 'CREATE SESSION', admin_option: 'NO' },
          ], total: 1 })
        if (view === 'tab_privs')
          return ok({ cols: [['grantee', 'text'], ['owner', 'text'], ['object', 'text'], ['privilege', 'text'], ['grantable', 'text']], rows: [], total: 0 })
        if (view === 'profiles')
          return ok({ cols: [['name', 'text']], rows: [{ name: 'DEFAULT' }], total: 1 })
        if (view === 'tablespaces')
          return ok({ cols: [['name', 'text']], rows: [{ name: 'USERS' }, { name: 'SYSTEM' }], total: 2 })
        if (view === 'quotas')
          return ok({ cols: [['name', 'text'], ['tablespace', 'text'], ['quota', 'text']], rows: [], total: 0 })
        return ok({ cols: [] as [string, string][], rows: [] as Record<string, unknown>[], total: 0 })
      }
      if (view === 'roles')
        return ok({ cols: [['name', 'text'], ['rolsuper', 'bool'], ['rolcanlogin', 'bool'], ['rolcreatedb', 'bool'], ['rolcreaterole', 'bool']], rows: [
          { name: 'postgres', rolsuper: true, rolcanlogin: true, rolcreatedb: true, rolcreaterole: true },
          { name: 'app_user', rolsuper: false, rolcanlogin: true, rolcreatedb: false, rolcreaterole: false },
          { name: 'readonly_group', rolsuper: false, rolcanlogin: false, rolcreatedb: false, rolcreaterole: false },
        ], total: 3 })
      if (view === 'users') {
        // as the servers answer: only MariaDB reports is_role, and its roles have no host
        const maria = uvSys === 'mariadb'
        const plugin = maria ? 'mysql_native_password' : 'caching_sha2_password'
        const accts = [
          { user: 'root', host: 'localhost', plugin, account_locked: 'N', password_expired: 'N' },
          { user: 'app', host: '%', plugin, account_locked: 'N', password_expired: 'N' },
          { user: 'read_only', host: maria ? '' : '%', plugin: '', account_locked: 'N', password_expired: 'N' },
        ]
        return ok({
          cols: [['user', 'text'], ['host', 'text'], ['plugin', 'text'], ['account_locked', 'text'], ['password_expired', 'text'], ...(maria ? [['is_role', 'text']] : [])] as [string, string][],
          rows: maria ? accts.map((x) => ({ ...x, is_role: x.host ? 'N' : 'Y' })) : accts,
          total: 3,
        })
      }
      if (view === 'schema_privs')
        return ok({ cols: [['grantee', 'text'], ['table_schema', 'text'], ['privilege_type', 'text'], ['is_grantable', 'text']], rows: [
          { grantee: "'app'@'%'", table_schema: 'library_db', privilege_type: 'SELECT', is_grantable: 'NO' },
        ], total: 1 })
      if (view === 'table_privs')
        return ok({ cols: [['grantee', 'text'], ['table_schema', 'text'], ['table_name', 'text'], ['privilege_type', 'text'], ['is_grantable', 'text']], rows: [], total: 0 })
      if (view === 'global_privs')
        return ok({ cols: [['grantee', 'text'], ['privilege_type', 'text'], ['is_grantable', 'text']], rows: [
          { grantee: "'root'@'localhost'", privilege_type: 'ALL PRIVILEGES', is_grantable: 'YES' },
        ], total: 1 })
      if (view === 'role_edges')
        return ok({ cols: [['role_user', 'text'], ['role_host', 'text'], ['member_user', 'text'], ['member_host', 'text'], ['with_admin_option', 'text']], rows: [], total: 0 })
      if (view === 'roles_mapping')
        return ok({ cols: [['member_host', 'text'], ['member_user', 'text'], ['role', 'text'], ['admin_option', 'text']], rows: [], total: 0 })
      if (view === 'default_roles')
        return ok({ cols: [['member_user', 'text'], ['member_host', 'text'], ['DEFAULT_ROLE_USER', 'text'], ['DEFAULT_ROLE_HOST', 'text']], rows: [], total: 0 })
      if (view === 'grants_for')
        return ok({ cols: [['Grants', 'text']], rows: [{ Grants: "GRANT SELECT ON `library_db`.* TO `app`@`%`" }], total: 1 })
      // MSSQL views
      if (view === 'logins')
        return ok({ cols: [['name', 'text'], ['type_desc', 'text'], ['is_disabled', 'bit'], ['create_date', 'text'], ['default_database_name', 'text'], ['is_policy_checked', 'bit']], rows: [
          { name: 'sa', type_desc: 'SQL_LOGIN', is_disabled: false, create_date: '2026-01-01 00:00:00', default_database_name: 'master', is_policy_checked: true },
          { name: 'app_login', type_desc: 'SQL_LOGIN', is_disabled: false, create_date: '2026-02-01 00:00:00', default_database_name: 'AppDb', is_policy_checked: true },
        ], total: 2 })
      if (view === 'server_role_members')
        return ok({ cols: [['role', 'text'], ['member', 'text']], rows: [{ role: 'sysadmin', member: 'sa' }], total: 1 })
      if (view === 'server_roles')
        return ok({ cols: [['name', 'text']], rows: [{ name: 'sysadmin' }, { name: 'dbcreator' }], total: 2 })
      if (view === 'db_users')
        return ok({ cols: [['name', 'text'], ['type_desc', 'text'], ['default_schema', 'text'], ['login_name', 'text'], ['orphaned', 'bit']], rows: [
          { name: 'app_user', type_desc: 'SQL_USER', default_schema: 'dbo', login_name: 'app_login', orphaned: false },
          { name: 'report_user', type_desc: 'SQL_USER', default_schema: 'dbo', login_name: '', orphaned: true },
        ], total: 2 })
      if (view === 'db_roles')
        return ok({ cols: [['name', 'text'], ['is_fixed_role', 'bit']], rows: [
          { name: 'db_owner', is_fixed_role: true }, { name: 'db_datareader', is_fixed_role: true }, { name: 'audit', is_fixed_role: false },
        ], total: 3 })
      if (view === 'db_role_members')
        return ok({ cols: [['role', 'text'], ['member', 'text']], rows: [{ role: 'db_datareader', member: 'app_user' }], total: 1 })
      if (view === 'db_permissions')
        return ok({ cols: [['principal', 'text'], ['state_desc', 'text'], ['permission_name', 'text'], ['securable', 'text'], ['column_name', 'text']], rows: [
          { principal: 'app_user', state_desc: 'GRANT', permission_name: 'SELECT', securable: 'SCHEMA::dbo', column_name: '' },
        ], total: 1 })
      if (view === 'server_permissions')
        return ok({ cols: [['principal', 'text'], ['state_desc', 'text'], ['permission_name', 'text'], ['class_desc', 'text']], rows: [], total: 0 })
      if (view === 'members')
        return ok({ cols: [['role', 'text'], ['member', 'text'], ['admin_option', 'bool'], ['grantor', 'text']], rows: [
          { role: 'readonly_group', member: 'app_user', admin_option: false, grantor: 'postgres' },
        ], total: 1 })
      if (view === 'table_grants')
        return ok({ cols: [['schema', 'text'], ['object', 'text'], ['kind', 'text'], ['grantee', 'text'], ['privilege_type', 'text'], ['is_grantable', 'bool']], rows: [
          { schema: 'public', object: 'students', kind: 'r', grantee: 'app_user', privilege_type: 'SELECT', is_grantable: false },
        ], total: 1 })
      if (view === 'schema_owners')
        return ok({ cols: [['schema', 'text'], ['owner', 'text']], rows: [
          { schema: 'public', owner: 'postgres' },
        ], total: 1 })
      if (view === 'schema_grants' || view === 'db_grants' || view === 'default_acl')
        return ok({ cols: [] as [string, string][], rows: [] as Record<string, unknown>[], total: 0 })
      if (view === 'can_manage')
        return ok({ cols: [['can_manage', 'bool']], rows: [{ can_manage: true }], total: 1 })
      return ok({ cols: [] as [string, string][], rows: [] as Record<string, unknown>[], total: 0 })
    }
    case 'object_definition': {
      const kind = String(args?.kind ?? 'object')
      const name = String(args?.name ?? 'obj')
      if (kind === 'view') return ok(`SELECT id, first_name, gpa\nFROM students\nWHERE status = 'active'`)
      if (kind === 'trigger') return ok(`CREATE TRIGGER ${name} BEFORE INSERT ON students\nFOR EACH ROW EXECUTE FUNCTION log_insert();`)
      if (compareDrift(args) && name === 'add_one')
        return ok(`CREATE OR REPLACE FUNCTION ${name}(x integer)\n RETURNS integer\n LANGUAGE sql\nAS $function$ SELECT x + 2 $function$`)
      return ok(`CREATE OR REPLACE FUNCTION ${name}(x integer)\n RETURNS integer\n LANGUAGE sql\nAS $function$ SELECT x + 1 $function$`)
    }
    case 'list_foreign_keys':
      return ok([
        { name: 'fk_enrollments_student', from_table: 'enrollments', from_column: 'student_id', to_table: 'students', to_column: 'id' },
        { name: 'fk_enrollments_course', from_table: 'enrollments', from_column: 'course_id', to_table: 'courses', to_column: 'id' },
      ])
    case 'list_indexes':
      if (indexesFail()) throw new Error('permission denied for relation pg_index')
      if (compareDrift(args) && String(args?.table ?? '') === 'students') return ok([{ name: 'students_pkey', method: 'btree', columns: ['id'], unique: true, primary: true }])
      return ok([
        { name: 'students_pkey', method: 'btree', columns: ['id'], unique: true, primary: true },
        { name: 'idx_students_gpa', method: 'btree', columns: ['gpa'], unique: false, primary: false },
      ])
    case 'list_index_ddl': {
      // Generate Scripts — the shapes a PostgreSQL catalog returns (pg_get_indexdef /
      // pg_get_constraintdef), for the demo tables of every schema.
      if (indexesFail()) throw new Error('permission denied for relation pg_index')
      const s = String(args?.schema ?? 'public')
      return ok([
        { table: 'students', name: 'students_pkey', role: 'primary', ddl: 'CONSTRAINT students_pkey PRIMARY KEY (id)', columns: ['id'] },
        { table: 'students', name: 'students_email_key', role: 'constraint', ddl: 'CONSTRAINT students_email_key UNIQUE (email)', columns: ['email'] },
        { table: 'students', name: 'idx_students_gpa', role: 'index', ddl: `CREATE INDEX idx_students_gpa ON ${s}.students USING btree (gpa DESC NULLS LAST)`, columns: ['gpa'] },
        { table: 'students', name: 'idx_students_name_lower', role: 'index', ddl: `CREATE INDEX idx_students_name_lower ON ${s}.students USING btree (lower((last_name)::text)) WHERE is_active`, columns: [] },
        { table: 'enrollments', name: 'enrollments_pkey', role: 'primary', ddl: 'CONSTRAINT enrollments_pkey PRIMARY KEY (student_id, course_id)', columns: ['student_id', 'course_id'] },
        { table: 'enrollments', name: 'idx_enrollments_course', role: 'index', ddl: `CREATE INDEX idx_enrollments_course ON ${s}.enrollments USING btree (course_id) INCLUDE (grade)`, columns: ['course_id'] },
      ])
    }
    case 'list_constraints':
      return ok([{ name: 'students_pkey', kind: 'PRIMARY KEY', definition: 'PRIMARY KEY (id)' }])
    case 'list_partitions':
      // Only the demo 'enrollments' table is partitioned (RANGE by year).
      return ok(
        (args?.table as string) === 'enrollments'
          ? [
              { name: 'enrollments_2023', method: 'RANGE', key: 'RANGE (enrolled_on)', expression: "FOR VALUES FROM ('2023-01-01') TO ('2024-01-01')", rows: 4120, position: 1 },
              { name: 'enrollments_2024', method: 'RANGE', key: 'RANGE (enrolled_on)', expression: "FOR VALUES FROM ('2024-01-01') TO ('2025-01-01')", rows: 5230, position: 2 },
              { name: 'enrollments_2025', method: 'RANGE', key: 'RANGE (enrolled_on)', expression: "FOR VALUES FROM ('2025-01-01') TO ('2026-01-01')", rows: 3130, position: 3 },
            ]
          : [],
      )
    case 'list_object_names': {
      // same objects the four list_* commands return, names + kind only
      return Promise.all([
        demoInvoke<{ name: string; kind: string }[]>('list_tables', args),
        demoInvoke<{ name: string; kind: string }[]>('list_routines', args),
        demoInvoke<{ name: string }[]>('list_triggers', args),
        demoInvoke<{ name: string }[]>('list_sequences', args),
      ]).then(([t, r, g, q]) => [
        ...t.map((x) => ({ kind: x.kind === 'view' ? 'view' : 'table', name: x.name })),
        ...r.map((x) => ({ kind: x.kind === 'procedure' ? 'procedure' : 'function', name: x.name })),
        ...g.map((x) => ({ kind: 'trigger', name: x.name })),
        ...q.map((x) => ({ kind: 'sequence', name: x.name })),
      ]) as Promise<T>
    }
    case 'list_routines':
      return ok([
        { schema: 'public', name: 'add_one', kind: 'function', params: [{ name: 'x', data_type: 'int4' }], return_type: 'int4' },
        { schema: 'public', name: 'current_load', kind: 'function', params: [], return_type: 'float8' },
        { schema: 'public', name: 'refresh_stats', kind: 'procedure', params: [] },
        { schema: 'public', name: 'recompute_ranks', kind: 'procedure', params: [] },
      ])
    case 'list_functions':
      // perf-gate seam: a pg_catalog-sized function list
      if (bigFnsSize() > 0)
        return ok(
          Array.from({ length: bigFnsSize() }, (_, i) => ({
            name: `pg_fn_${i}`,
            signature: `pg_fn_${i}(a text, b integer)`,
            detail: 'function',
          })),
        )
      // A small slice standing in for the server catalog (pg_proc etc.). The real
      // engines return hundreds; the frontend merges these with its static set.
      return ok([
        { name: 'to_char', signature: 'to_char(timestamp, text)', detail: 'function' },
        { name: 'date_trunc', signature: 'date_trunc(text, timestamp)', detail: 'function' },
        { name: 'jsonb_agg', signature: 'jsonb_agg(anyelement)', detail: 'aggregate' },
        { name: 'regexp_replace', signature: 'regexp_replace(text, text, text)', detail: 'function' },
        { name: 'split_part', signature: 'split_part(text, text, integer)', detail: 'function' },
      ])
    case 'list_triggers':
      return ok([
        { schema: 'public', name: 'trg_audit', table: 'students', event: 'BEFORE INSERT' },
        { schema: 'public', name: 'trg_updated_at', table: 'courses', event: 'BEFORE UPDATE' },
      ])
    case 'list_sequences':
      return ok([])
    case 'exec_statement': {
      // Collation unification (MySQL/MariaDB) — feed the audit dialog demo data.
      const stmtSql = String(args?.sql ?? '')
      // Data Transfer e2e (?transferDemo=1): a paged export SELECT → 3 rows on the
      // first page, empty after; a verify COUNT → 3. CREATE/TRUNCATE/INSERT fall
      // through to the generic DDL/DML branches below (ok).
      if (transferDemoMode()) {
        if (/^\s*select\s+count\(\*\)\s+as\s+n\b/i.test(stmtSql)) {
          return ok({ ok: true, result: { cols: [['n', 'int8']], rows: [{ n: 3 }], total: 1 }, duration_ms: 2 })
        }
        const tx = stmtSql.match(/^\s*select\s+(.+?)\s+from\s+.+?\s+(?:limit\s+\d+\s+)?offset\s+(\d+)/i)
        if (tx) {
          const offset = Number(tx[2])
          const colNames = tx[1].split(',').map((c) => c.replace(/["`[\]]/g, '').trim())
          const cols = colNames.map((c) => [c, 'text'] as [string, string])
          const rows = offset > 0 ? [] : [0, 1, 2].map((i) => Object.fromEntries(colNames.map((c, j) => [c, j === 0 ? i + 1 : `${c}-${i}`])))
          return ok({ ok: true, result: { cols, rows, total: rows.length }, duration_ms: 3 })
        }
      }
      // Data Compare e2e (?compareDemo=1): the keyed SELECT returns per-connection
      // rows so the two sides drift; everything else (sync INSERT/UPDATE/DELETE)
      // falls through to the generic DML branches (ok).
      if (compareDemoMode()) {
        const cmp = compareDemoRows(args, stmtSql)
        if (cmp) {
          const cols = (Object.keys(cmp[0] ?? { id: 0 })).map((c) => [c, c === 'id' ? 'int4' : 'text'] as [string, string])
          return ok({ ok: true, result: { cols, rows: cmp, total: cmp.length }, duration_ms: 3 })
        }
      }
      // ALTER/RENAME DATABASE — recorded, so the tree shows the new name on reload.
      const renDbM = stmtSql.match(
        /^\s*(?:ALTER\s+DATABASE\s+(\S+)\s+(?:RENAME\s+TO|MODIFY\s+NAME\s*=)\s*(\S+)|RENAME\s+DATABASE\s+(\S+)\s+TO\s+(\S+))/i,
      )
      if (renDbM) {
        demoRenamedDbs.set(demoIdent(renDbM[1] ?? renDbM[3]), demoIdent(renDbM[2] ?? renDbM[4]))
        return ok({ ok: true, duration_ms: 9 })
      }
      // CREATE SCHEMA — recorded, so the tree really gains it on reload. (CREATE USER
      // is NOT recorded here: Users & Privileges runs plenty of those and they are
      // not schemas on the engines those tests use.)
      const crScM = stmtSql.match(CREATE_SCHEMA_RE)
      if (crScM) {
        demoCreatedSchemas.add(demoIdent(crScM[1]))
        return ok({ ok: true, duration_ms: 6 })
      }
      // Table / routine rename from the Rename popup — recorded (last name part), so
      // the tree shows the new name on reload. PG/DuckDB/SQLite/Oracle: ALTER TABLE …
      // RENAME TO; MySQL/CH: RENAME TABLE a TO b; PG routines: ALTER FUNCTION f(args).
      const lastIdent = (q: string) => demoIdent((q.match(/"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]|[^."`[\]\s]+/g) ?? [q]).pop() ?? q)
      const renObjM =
        stmtSql.match(/^\s*ALTER\s+(?:TABLE|FUNCTION|PROCEDURE)\s+(.+?)(?:\([^)]*\))?\s+RENAME\s+TO\s+(.+?);?\s*$/i) ??
        stmtSql.match(/^\s*RENAME\s+TABLE\s+(.+?)\s+TO\s+(.+?);?\s*$/i)
      if (renObjM) {
        demoRenamedObjects.set(lastIdent(renObjM[1]), lastIdent(renObjM[2]))
        return ok({ ok: true, duration_ms: 8 })
      }
      // ALTER SCHEMA … RENAME TO — recorded, so the tree shows the new name.
      const renScM = stmtSql.match(/^\s*ALTER\s+SCHEMA\s+(\S+)\s+RENAME\s+TO\s+(\S+)/i)
      if (renScM) {
        demoRenamedSchemas.set(demoIdent(renScM[1]), demoIdent(renScM[2]))
        return ok({ ok: true, duration_ms: 7 })
      }
      // Realistic statement errors with a position, like PostgreSQL reports them:
      // a typo'd keyword is a syntax error, a table named `no_such_…` does not exist.
      const posOf = (offset: number) => {
        const before = stmtSql.slice(0, offset).split('\n')
        return { line: before.length, col: (before[before.length - 1]?.length ?? 0) + 1 }
      }
      const typo = /^(\s*(?:--[^\n]*\n\s*)*)(SELEC|SLECT|UPDTE|DELTE|INSRT)\b/i.exec(stmtSql)
      if (typo) {
        return ok({
          ok: false,
          error: {
            system: 'postgres',
            code: '42601',
            message: `syntax error at or near "${typo[2]}"`,
            position: posOf(typo[1].length),
            severity: 'error',
            raw: `ERROR:  syntax error at or near "${typo[2]}"`,
          },
          duration_ms: 1,
        })
      }
      const missing = /\b(?:from|join|into|update)\s+(no_such_\w+)/i.exec(stmtSql)
      if (missing) {
        return ok({
          ok: false,
          error: {
            system: 'postgres',
            code: '42P01',
            message: `relation "${missing[1]}" does not exist`,
            position: posOf(missing.index + missing[0].length - missing[1].length),
            hint: 'Table does not exist. Check the current schema or the table name.',
            severity: 'error',
            raw: `ERROR:  relation "${missing[1]}" does not exist`,
          },
          duration_ms: 2,
        })
      }
      // DROP SCHEMA — mirrors the server: RESTRICT (the default) is REFUSED while the
      // schema still holds objects, so the app has to surface that error and let the
      // user retry with CASCADE. Recorded on success so the tree really loses it.
      const dropScM = stmtSql.match(/^\s*DROP\s+SCHEMA\s+(?:IF\s+EXISTS\s+)?(\S+)\s*(CASCADE|RESTRICT)?/i)
      if (dropScM) {
        const scName = demoIdent(dropScM[1])
        if (!/CASCADE/i.test(dropScM[2] ?? '')) {
          return ok({
            ok: false,
            error: {
              system: 'postgres',
              code: '2BP01',
              message: `cannot drop schema ${scName} because other objects depend on it`,
              severity: 'error',
              raw: `DETAIL: table ${scName}.students depends on schema ${scName}`,
            },
            duration_ms: 5,
          })
        }
        demoDroppedSchemas.add(scName)
        return ok({ ok: true, duration_ms: 11 })
      }
      // DROP DATABASE — recorded, so the tree really loses that database on reload.
      const dropDbM = stmtSql.match(/^\s*DROP\s+DATABASE\s+(?:IF\s+EXISTS\s+)?(\S+)/i)
      if (dropDbM) {
        demoDroppedDbs.add(dropDbM[1].replace(/[`"\[\];]/g, '').trim())
        return ok({ ok: true, duration_ms: 12 })
      }
      // Not on the session-setup `SET search_path` the PG editor sends before a
      // run — the seam has to hit the user's statement.
      if (!/^\s*SET\s/i.test(stmtSql) && takeConnLost()) {
        return ok({
          ok: false,
          error: {
            system: 'postgres',
            code: 'CONNECTION_LOST',
            message:
              'Connection lost — the server closed it (idle timeout, restart, or a dropped network/SSH tunnel). Reconnect, then run again.',
            severity: 'error',
            raw: 'expected to read 5 bytes, got 0 bytes at EOF',
          },
          duration_ms: 2,
        })
      }
      // Like a real server: DML without RETURNING reports how many rows it touched,
      // DDL / transaction / session statements simply succeed — neither returns a
      // result set (so the Result panel lists them in Messages, not as tabs).
      const lead = stmtSql.replace(/^(?:\s+|--[^\n]*\n?|\/\*[\s\S]*?\*\/)+/, '')
      if (/^(insert|update|delete|merge)\b/i.test(lead) && !/\breturning\b/i.test(lead)) {
        return ok({ ok: true, affected: /\bwhere\s+\w+\s*=\s*\d+\s*;?\s*$/i.test(lead) ? 1 : 12, duration_ms: 5 })
      }
      if (/^(create|alter|drop|truncate|grant|revoke|comment|begin|commit|rollback|start|savepoint|release|vacuum|analyze)\b/i.test(lead)) {
        return ok({ ok: true, duration_ms: 4 })
      }
      // Perf harness hook: `SELECT * FROM perf_rows_<N>` returns N generated rows
      // with a wide, mostly-NULL schema (mirrors a real classes-grades export) so
      // the result-view performance test can load a genuine large set. Never typed
      // by a user; guarded by the sentinel table name.
      const perfM = stmtSql.match(/perf_rows_(\d+)/i)
      if (perfM) {
        const n = Math.min(Number(perfM[1]) || 0, 2_000_000)
        const cols: [string, string][] = [
          ['key_id', 'int4'], ['customer_id', 'int4'], ['class_id', 'int4'], ['class_term', 'int4'],
          ['a_math_score', 'varchar'], ['a_math_graduate_score', 'varchar'], ['a_math_grade', 'varchar'],
          ['b_science_score', 'varchar'], ['b_science_graduate_score', 'varchar'], ['b_science_grade', 'varchar'],
          ['c_sport_score', 'varchar'], ['c_sport_grade', 'varchar'], ['created_at', 'timestamp'], ['note', 'varchar'],
        ]
        const rows = new Array(n)
        for (let i = 0; i < n; i++) {
          rows[i] = {
            key_id: i + 1, customer_id: 42261 + i, class_id: 1359, class_term: 11,
            a_math_score: null, a_math_graduate_score: null, a_math_grade: null,
            b_science_score: null, b_science_graduate_score: null, b_science_grade: null,
            c_sport_score: null, c_sport_grade: null, created_at: '2026-01-01 00:00:00', note: null,
          }
        }
        return ok({ ok: true, result: { cols, rows, total: n }, duration_ms: 239 })
      }
      // `SELECT * FROM varlen_rows_<N>`: N rows whose text lengths change down the
      // result (short at the top, long further down) — what makes column widths
      // jump when a grid sizes columns from only the rows it has drawn.
      const varM = stmtSql.match(/varlen_rows_(\d+)/i)
      if (varM) {
        const n = Math.min(Number(varM[1]) || 0, 100_000)
        const cols: [string, string][] = [['id', 'int8'], ['code', 'varchar'], ['title', 'varchar'], ['note', 'text']]
        const rows = Array.from({ length: n }, (_, i) => ({
          id: i < 100 ? i + 1 : 1_000_000_000 + i,
          code: i % 97 === 50 ? `ORD-${'X'.repeat(30)}-${i}` : `C${i % 10}`,
          title: i < 100 ? 'Short' : `A much longer title for row number ${i} that keeps going`,
          note: i % 13 === 0 ? null : 'n'.repeat((i * 7) % 40),
        }))
        return ok({ ok: true, result: { cols, rows, total: n }, duration_ms: 12 })
      }
      // An EDITABLE query result: `profiles` has a primary key and its columns are
      // known (list_columns), so a plain SELECT from it can be edited in the grid.
      // Stateful — apply_grid_changes writes here, so re-reading shows the change.
      if (/^\s*select\b[\s\S]*\bfrom\s+profiles\b/i.test(stmtSql)) {
        const all = demoProfiles.map((r) => ({ ...r }))
        const sel = stmtSql.match(/^\s*select\s+([\s\S]*?)\s+from\s/i)?.[1].trim() ?? '*'
        const names = sel === '*' ? ['id', 'display_name', 'settings', 'last_login'] : sel.split(',').map((s) => s.trim())
        const types: Record<string, string> = { id: 'int4', display_name: 'varchar', settings: 'jsonb', last_login: 'timestamptz' }
        const cols = names.map((n) => [n, types[n] ?? 'text'] as [string, string])
        const rows = all.map((r) => Object.fromEntries(names.map((n) => [n, (r as Record<string, unknown>)[n] ?? null])))
        return ok({ ok: true, result: { cols, rows, total: rows.length }, duration_ms: 6 })
      }
      // A read-only result carrying a JSON column: the grid must offer the JSON
      // VIEWER there (no Save) — `payload` is not a column the demo table reports,
      // so the result does not map back to a table and stays read-only.
      if (/json_demo/i.test(stmtSql)) {
        return ok({
          ok: true,
          result: {
            cols: [['id', 'int4'], ['payload', 'jsonb']] as [string, string][],
            rows: [{ id: 1, payload: { kind: 'read-only', tags: ['x'] } }],
            total: 1,
          },
          duration_ms: 7,
        })
      }
      // Table Data Viewer footer: a plain COUNT(*) → a fixed demo total (0 rows
      // under ?emptyTable=1, so the footer agrees with the empty grid).
      if (/^\s*SELECT\s+COUNT\(\*\)/i.test(stmtSql)) {
        const c = emptyTableMode() ? 0 : 3842
        return ok({ ok: true, result: { cols: [['c', 'int8']], rows: [{ c }], total: 1 }, duration_ms: 4 })
      }
      // New Database dialog — charset/collation lists read from the server. Each
      // branch mirrors the shape of the real catalog query in sql/database-options.ts.
      if (/information_schema[.]CHARACTER_SETS/i.test(stmtSql)) {
        return ok({ ok: true, result: { cols: [['name', 'text'], ['default_collation', 'text']], rows: [
          { name: 'latin1', default_collation: 'latin1_swedish_ci' },
          { name: 'utf8mb3', default_collation: 'utf8mb3_general_ci' },
          { name: 'utf8mb4', default_collation: 'utf8mb4_0900_ai_ci' },
        ], total: 3 }, duration_ms: 3 })
      }
      if (/@@character_set_server/i.test(stmtSql)) {
        return ok({ ok: true, result: { cols: [['charset', 'text'], ['collation', 'text']], rows: [{ charset: 'utf8mb4', collation: 'utf8mb4_0900_ai_ci' }], total: 1 }, duration_ms: 2 })
      }
      if (/information_schema[.]COLLATIONS/i.test(stmtSql) && /AS charset/i.test(stmtSql)) {
        return ok({ ok: true, result: { cols: [['name', 'text'], ['charset', 'text'], ['is_default', 'text']], rows: [
          { name: 'latin1_swedish_ci', charset: 'latin1', is_default: 'Yes' },
          { name: 'utf8mb4_0900_ai_ci', charset: 'utf8mb4', is_default: 'Yes' },
          { name: 'utf8mb4_general_ci', charset: 'utf8mb4', is_default: '' },
          { name: 'utf8mb4_unicode_ci', charset: 'utf8mb4', is_default: '' },
        ], total: 4 }, duration_ms: 3 })
      }
      if (/fn_helpcollations/i.test(stmtSql)) {
        return ok({ ok: true, result: { cols: [['name', 'text']], rows: [
          { name: 'Latin1_General_CI_AS' }, { name: 'Latin1_General_CS_AS' }, { name: 'SQL_Latin1_General_CP1_CI_AS' }, { name: 'Vietnamese_CI_AS' },
        ], total: 4 }, duration_ms: 4 })
      }
      if (/SERVERPROPERTY[(]'Collation'[)]/i.test(stmtSql)) {
        return ok({ ok: true, result: { cols: [['collation', 'text']], rows: [{ collation: 'SQL_Latin1_General_CP1_CI_AS' }], total: 1 }, duration_ms: 2 })
      }
      if (/pg_encoding_to_char[(]i[)]/i.test(stmtSql)) {
        return ok({ ok: true, result: { cols: [['name', 'text']], rows: [{ name: 'SQL_ASCII' }, { name: 'LATIN1' }, { name: 'UTF8' }, { name: 'WIN1258' }], total: 4 }, duration_ms: 3 })
      }
      if (/AS locale/i.test(stmtSql) && /datcollate/i.test(stmtSql)) {
        return ok({ ok: true, result: { cols: [['locale', 'text']], rows: [{ locale: 'C' }, { locale: 'en_US.utf8' }, { locale: 'POSIX' }, { locale: 'vi_VN.utf8' }], total: 4 }, duration_ms: 3 })
      }
      if (/datname = 'template1'/i.test(stmtSql)) {
        return ok({ ok: true, result: { cols: [['encoding', 'text'], ['lc_collate', 'text'], ['lc_ctype', 'text']], rows: [{ encoding: 'UTF8', lc_collate: 'en_US.utf8', lc_ctype: 'en_US.utf8' }], total: 1 }, duration_ms: 2 })
      }
      if (/nls_database_parameters/i.test(stmtSql)) {
        return ok({ ok: true, result: { cols: [['parameter', 'text'], ['value', 'text']], rows: [{ parameter: 'NLS_CHARACTERSET', value: 'AL32UTF8' }, { parameter: 'NLS_NCHAR_CHARACTERSET', value: 'AL16UTF16' }], total: 2 }, duration_ms: 3 })
      }
      if (/information_schema\.SCHEMATA/i.test(stmtSql) && /DEFAULT_COLLATION_NAME/i.test(stmtSql)) {
        return ok({ ok: true, result: { cols: [['charset', 'text'], ['collation', 'text']], rows: [{ charset: 'utf8mb4', collation: 'utf8mb4_0900_ai_ci' }], total: 1 }, duration_ms: 3 })
      }
      if (/information_schema\.COLLATIONS/i.test(stmtSql)) {
        return ok({ ok: true, result: { cols: [['name', 'text'], ['is_default', 'text']], rows: [{ name: 'utf8mb4_0900_ai_ci', is_default: 'Yes' }, { name: 'utf8mb4_general_ci', is_default: '' }, { name: 'utf8mb4_unicode_ci', is_default: '' }], total: 3 }, duration_ms: 3 })
      }
      if (/GROUP_CONCAT\(DISTINCT c\.COLLATION_NAME/i.test(stmtSql)) {
        return ok({
          ok: true,
          result: {
            cols: [['table_name', 'text'], ['table_collation', 'text'], ['column_collations', 'text']],
            rows: [
              { table_name: 'sequences', table_collation: 'utf8mb4_0900_ai_ci', column_collations: 'utf8mb4_0900_ai_ci' },
              { table_name: 'audit_log', table_collation: 'utf8mb4_general_ci', column_collations: 'utf8mb4_general_ci' },
            ],
            total: 2,
          },
          duration_ms: 4,
        })
      }
      return ok({
        ok: true,
        result: {
          cols: [
            ['id', 'int4'],
            ['first_name', 'varchar'],
            ['gpa', 'numeric'],
          ],
          rows: [
            { id: 1, first_name: 'An', gpa: 3.9 },
            { id: 2, first_name: 'Binh', gpa: 3.7 },
            { id: 3, first_name: 'Chi', gpa: null },
          ],
          total: 3,
        },
        duration_ms: 12,
      })
    }
    case 'cancel_query':
      return ok({ cancelled: true })
    case 'list_history':
      // port HISTORY của prototype (dòng 3761)
      return ok([
        { connection_id: 'c1', system: 'postgres', sql: "SELECT * FROM students WHERE status='active'", duration_ms: 22, row_count: 214, ok: true, error: null, executed_at: '2026-06-30 10:23:14' },
        { connection_id: 'c1', system: 'postgres', sql: 'SELECT first_name, last_name, gpa FROM students ORDER BY gpa DESC LIMIT 25', duration_ms: 6, row_count: 25, ok: true, error: null, executed_at: '2026-06-30 10:21:02' },
        { connection_id: 'c1', system: 'postgres', sql: "UPDATE enrollments SET grade='A' WHERE course_id=3", duration_ms: 9, row_count: 18, ok: true, error: null, executed_at: '2026-06-30 10:18:47' },
        { connection_id: 'c8', system: 'clickhouse', sql: 'SELECT event_type, count() FROM lms_events GROUP BY event_type', duration_ms: 18, row_count: 7, ok: true, error: null, executed_at: '2026-06-30 10:15:30' },
        { connection_id: 'c1', system: 'postgres', sql: 'SELECT department, count(id) FROM courses GROUP BY department', duration_ms: 5, row_count: 7, ok: true, error: null, executed_at: '2026-06-30 10:12:09' },
      ])
    case 'list_snippets':
      return ok([
        { id: 's1', name: 'Active students', sql: "SELECT * FROM students WHERE status='active';", system: 'postgres', updated_at: '2026-06-29 09:00:00' },
        { id: 's2', name: 'Top GPA', sql: 'SELECT first_name, gpa FROM students ORDER BY gpa DESC LIMIT 25;', system: 'postgres', updated_at: '2026-06-28 14:30:00' },
      ])
    case 'save_snippet':
    case 'delete_snippet':
      return ok(null)
    case 'preview_grid_changes': {
      const changes = (args?.changes as Array<{ kind: string; table: string }>) ?? []
      // test seam: the exact changes the grid built, so a spec can assert WHICH row
      // an edit targets (its key values), not just that an UPDATE exists.
      if (typeof window !== 'undefined') (window as unknown as { __ipcGridChanges?: unknown }).__ipcGridChanges = changes
      return ok(changes.map((c) => `-- ${c.kind.toUpperCase()} ${c.table} (demo preview)`))
    }
    case 'apply_grid_changes': {
      const changes = (args?.changes as Array<{ kind: string; table: string; pk?: { name: string; value: unknown }[]; set?: { name: string; value: unknown }[] }>) ?? []
      if (typeof window !== 'undefined') (window as unknown as { __ipcGridChanges?: unknown }).__ipcGridChanges = changes
      // `profiles` (editable query result demo) keeps its writes
      for (const c of changes) {
        if (c.table !== 'profiles' || c.kind !== 'update') continue
        const id = c.pk?.find((p) => p.name === 'id')?.value
        const row = demoProfiles.find((r) => r.id === Number(id))
        if (row) for (const s of c.set ?? []) (row as Record<string, unknown>)[s.name] = s.value
      }
      return ok(changes.length)
    }
    case 'exec_filtered': {
      // Table Data Viewer (editable grid). Carries the two shapes a JSON cell can
      // arrive in, so the JSON editor is exercised on the real path: a decoded
      // document in a json column, and a document stored in a text column.
      const viewerCols: [string, string][] = [
        ['id', 'int4'],
        ['first_name', 'varchar'],
        ['gpa', 'numeric'],
        ['config', 'jsonb'],
        ['prefs_text', 'nvarchar'],
      ]
      // A table with no rows still reports its columns (see emptyTableMode).
      if (emptyTableMode()) return ok({ ok: true, result: { cols: viewerCols, rows: [], total: 0 }, duration_ms: 4 })
      // `?viewerRows=N`: a big table, served one page (LIMIT/OFFSET) at a time
      const bigN = bigParam('viewerRows')
      if (bigN) {
        const limit = Number(args?.limit ?? 100)
        const offset = Number(args?.offset ?? 0)
        const rows = Array.from({ length: Math.max(0, Math.min(limit, bigN - offset)) }, (_, k) => ({
          id: offset + k + 1,
          first_name: `Student ${offset + k + 1}`,
          gpa: 3,
          config: null,
          prefs_text: null,
        }))
        return ok({ ok: true, result: { cols: viewerCols, rows, total: rows.length }, duration_ms: 8 })
      }
      const allRows: Record<string, unknown>[] = [
        { id: 1, first_name: 'An', gpa: 3.9, config: { theme: 'dark', tags: ['a', 'b'] }, prefs_text: '{"lang":"vi"}' },
        { id: 2, first_name: 'Binh', gpa: 3.7, config: { theme: 'light', tags: [] }, prefs_text: '{"lang":"en"}' },
        { id: 3, first_name: 'Chi', gpa: null, config: null, prefs_text: null },
      ]
      // `=` conditions filter like a server would, so the filtered view is real.
      const conds = ((args?.filters as Array<{ col: string; op: string; value?: unknown }>) ?? []).filter((f) => f.op === '=')
      const match = (r: Record<string, unknown>, f: { col: string; value?: unknown }) => String(r[f.col] ?? '') === String(f.value ?? '')
      const rows = conds.length
        ? allRows.filter((r) => (args?.combinatorOr ? conds.some((f) => match(r, f)) : conds.every((f) => match(r, f))))
        : allRows
      return ok({
        ok: true,
        result: {
          cols: viewerCols,
          rows,
          total: rows.length,
        },
        duration_ms: 12,
      })
    }
    // stream-workspace:redis — every redis_* command is answered by redis/demo.ts above.
    case 'nats_info':
      return ok({ version: '2.10.14', server_name: 'nats-demo', host: '10.0.1.9', port: 4222, max_payload: 1048576, client_id: 42, go: 'go1.22' })
    case 'nats_subscribe':
      natsDemoSubs.set(String(args?.connId), String(args?.subject ?? ''))
      return ok(null)
    case 'nats_unsubscribe':
      natsDemoSubs.delete(String(args?.connId))
      return ok(null)
    case 'nats_publish': {
      const conn = String(args?.connId)
      const subject = String(args?.subject ?? '')
      const filter = natsDemoSubs.get(conn)
      if (filter && subjectMatches(filter, subject)) {
        const msg: DemoNatsMsg = { conn_id: conn, subject, reply: String(args?.reply ?? ''), payload: String(args?.payload ?? '') }
        setTimeout(() => natsDemoListeners.forEach((l) => l(msg)), 0)
      }
      return ok(null)
    }
    case 'nats_request':
      return ok('{"ok":true,"demo":"reply"}')
    case 'nats_js_streams':
      // stream-workspace:nats — plus the retention limits the Streams detail reads in words
      return ok(demoNatsStreams.map((s) => ({ ...s, ...natsDemoStreamLimits(s.name, s.messages), subjects: [...s.subjects], subjects_count: s.subjects.length })))
    // stream-workspace:nats — account usage + the stateful key-value store (stream/nats-kv-demo.ts)
    case 'nats_account_info':
      return ok(natsDemoAccount(demoNatsStreams, demoNatsStreams.reduce((a, s) => a + s.consumers, 0)))
    case 'nats_kv_buckets':
    case 'nats_kv_create':
    case 'nats_kv_delete_bucket':
    case 'nats_kv_keys':
    case 'nats_kv_get':
    case 'nats_kv_put':
    case 'nats_kv_delete':
    case 'nats_kv_status':
    case 'nats_kv_bucket_list':
    case 'nats_kv_entries':
    case 'nats_kv_entry':
    case 'nats_kv_history':
    case 'nats_kv_put_version':
    case 'nats_kv_purge':
    case 'nats_kv_create_bucket':
    case 'nats_kv_watch':
    case 'nats_kv_unwatch':
      try {
        return ok(natsKvDemo(cmd, args ?? {}))
      } catch (e) {
        return Promise.reject(String((e as Error).message ?? e))
      }
    case 'nats_js_subject_messages':
    case 'nats_js_subject_stats':
    case 'nats_js_subject_page': {
      // Demo subject: 250 retained messages, SPARSE inside the stream (one every
      // 4th sequence — a subject is normally just a slice of a busy stream). Time
      // increases with sequence so newest-by-time == highest sequence.
      const TOTAL = 250
      const SPACING = 4
      const LAST_SEQ = TOTAL * SPACING
      const base = Date.UTC(2026, 5, 30, 10, 0, 0)
      const subj = (args?.subject as string) ?? 'orders.eu'
      // The "events" stream carries a small set of REAL subjects, and the mock
      // applies the NATS matching rules (tokens, `*` = one token, `>` = the rest)
      // to whatever filter it is asked for — that is what makes the grid's subject
      // search testable: a filter narrows the messages AND the total, exactly as a
      // server would. Any other subject keeps the old shape (every message is it).
      const SUBJECTS = ['events.alpha', 'events.beta', 'events.gamma', 'events.alpha.1', 'events.alpha.2']
      const natsMatch = (filter: string, s: string): boolean => {
        const f = filter.split('.')
        const t = s.split('.')
        for (let i = 0; i < f.length; i++) {
          if (f[i] === '>') return t.length > i
          if (i >= t.length) return false
          if (f[i] === '*') continue
          if (f[i] !== t[i]) return false
        }
        return f.length === t.length
      }
      const known = subj.startsWith('events.')
      const subjectOf = (seq: number) => SUBJECTS[(seq / SPACING - 1) % SUBJECTS.length]
      const keep = (seq: number) => (known ? natsMatch(subj, subjectOf(seq)) : true)
      const totalFor = known
        ? Array.from({ length: TOTAL }, (_, i) => (i + 1) * SPACING).filter(keep).length
        : TOTAL
      const msg = (seq: number) => ({
        seq,
        subject: known ? subjectOf(seq) : subj,
        // `?bigPayload=N`: a document with N fields — a payload taller than the viewer
        payload: bigParam('bigPayload')
          ? JSON.stringify(Object.fromEntries([['id', 1000 + seq / SPACING - 1], ...Array.from({ length: bigParam('bigPayload') }, (_, i) => [`field_${i}`, `value number ${i} of a long demo document`])]))
          : `{"id":${1000 + seq / SPACING - 1}}`,
        time: new Date(base + seq * 1000).toISOString(),
        key: `msg-${1000 + seq / SPACING - 1}`,
      })
      // the subject's total, as the subject index reports it (same numbers the grid pages through)
      if (cmd === 'nats_js_subject_stats') {
        // ?subjectStatsFail=1: the server refuses to count (e.g. a permissions error)
        if (hasParam('subjectStatsFail')) return Promise.reject('permissions violation for subscription to "$JS.API.STREAM.INFO"')
        return ok({ total: totalFor, last_seq: LAST_SEQ })
      }
      if (cmd === 'nats_js_subject_page') {
        // Newest-first cursor paging: the newest pageSize messages at or before endSeq.
        const pageSize = Math.max(1, Number(args?.pageSize ?? 100))
        const end = Math.min(LAST_SEQ, Number(args?.endSeq ?? LAST_SEQ) || LAST_SEQ)
        const out = []
        for (let seq = Math.floor(end / SPACING) * SPACING; seq >= SPACING && out.length < pageSize; seq -= SPACING) {
          if (keep(seq)) out.unshift(msg(seq))
        }
        return ok({ msgs: out, probes: 1, total: totalFor, last_seq: LAST_SEQ })
      }
      // legacy forward browse: messages from startSeq onwards, bounded by limit
      const limit = Math.max(1, Number(args?.limit ?? 100))
      const startSeq = Math.max(1, Number(args?.startSeq ?? 1))
      const out = []
      for (let seq = Math.ceil(startSeq / SPACING) * SPACING; seq <= LAST_SEQ && out.length < limit; seq += SPACING) {
        if (keep(seq)) out.push(msg(seq))
      }
      return ok(out)
    }
    case 'nats_js_stream_subjects': {
      // The server's per-subject index. The mock mirrors the demo stream's subjects
      // (including mixed case, like real _INBOX names) and applies the same
      // case-insensitive prefix match the driver does.
      const all = [
        { subject: 'events.alpha', messages: 50 },
        { subject: 'events.alpha.1', messages: 50 },
        { subject: 'events.alpha.2', messages: 50 },
        { subject: 'events.beta', messages: 50 },
        { subject: 'events.gamma', messages: 50 },
        { subject: '_INBOX.opJXokMoF2', messages: 128 },
        { subject: '_INBOX.opJXokMoF2.1', messages: 64 },
        { subject: '_INBOX.SIhRBL845v', messages: 32 },
        { subject: '_INBOX.4iJnssqTsA', messages: 16 },
      ]
      const want = String(args?.prefix ?? '').toLowerCase()
      const limit = Math.max(1, Number(args?.limit ?? 200))
      const filt = String(args?.filter ?? '>')
      const inFilter = (s: string) => {
        const f = filt.split('.')
        const t = s.split('.')
        for (let i = 0; i < f.length; i++) {
          if (f[i] === '>') return t.length > i
          if (i >= t.length) return false
          if (f[i] === '*') continue
          if (f[i] !== t[i]) return false
        }
        return f.length === t.length
      }
      const scoped = all.filter((x) => inFilter(x.subject))
      const hits = scoped.filter((x) => !want || x.subject.toLowerCase().startsWith(want))
      return ok({
        subjects: hits.slice(0, limit).sort((a, b) => b.messages - a.messages || a.subject.localeCompare(b.subject)),
        matched: hits.length,
        scanned: scoped.length,
      })
    }
    case 'nats_js_purge_subject':
      // clears the subject's messages only — the subject stays in the stream
      return ok(null)
    case 'nats_js_remove_subject': {
      // stateful like the real server: the subject leaves the stream's config, the
      // last subject can't go
      const stream = String(args?.stream ?? '')
      const subject = String(args?.subject ?? '')
      const st = demoNatsStreams.find((s) => s.name === stream)
      if (st && st.subjects.length <= 1) throw new Error('A stream needs at least one subject — delete the stream instead')
      demoNatsStreams = demoNatsStreams.map((s) => (s.name === stream ? { ...s, subjects: s.subjects.filter((x) => x !== subject) } : s))
      return ok(null)
    }
    case 'nats_js_add_subject':
      return ok(null)
    case 'nats_js_consumers':
      // `?manyConsumers=N` (demo only): a stream read by dozens of services
      return ok([
        ...Array.from({ length: bigParam('manyConsumers') }, (_, i) => ({
          name: `service-${String(i + 1).padStart(2, '0')}-worker`,
          deliver_policy: 'All',
          ack_policy: 'Explicit',
          filter_subject: '',
          num_pending: 0,
          num_ack_pending: 0,
          ack_floor_stream_seq: 1000,
          delivered_stream_seq: 1000,
        })),
        { name: 'order-processor', deliver_policy: 'All', ack_policy: 'Explicit', filter_subject: 'orders.new', num_pending: 12, num_ack_pending: 0, ack_floor_stream_seq: 990, delivered_stream_seq: 990 },
        { name: 'eu-fulfilment', deliver_policy: 'All', ack_policy: 'Explicit', filter_subject: 'orders.eu', num_pending: 10, num_ack_pending: 4, ack_floor_stream_seq: 980, delivered_stream_seq: 996 },
        { name: 'audit', deliver_policy: 'New', ack_policy: 'None', filter_subject: '', num_pending: 0, num_ack_pending: 0, ack_floor_stream_seq: 1000, delivered_stream_seq: 1000 },
      ])
    case 'nats_js_peek': {
      // like the server: a sequence past the stream's end (or 0) is "no message found"
      const seq = Number(args?.seq ?? 0)
      if (!(seq >= 1 && seq <= 1000) || seq === 13) return Promise.reject(`Failed to peek seq ${seq}: no message found`)
      return ok({ seq, subject: seq % 2 ? 'orders.eu' : 'orders.us', payload: `{"id":${seq},"total":42.5,"currency":"EUR"}`, time: '2026-06-30T10:23:14Z', key: `msg-${seq}` })
    }
    case 'nats_js_create_stream': {
      const name = String(args?.name ?? '')
      const subjects = (args?.subjects as string[]) ?? []
      if (name && !demoNatsStreams.some((s) => s.name === name)) {
        demoNatsStreams = [...demoNatsStreams, { name, subjects, retention: 'Limits', storage: 'File', messages: 0, bytes: 0, consumers: 0 }]
      }
      return ok(null)
    }
    case 'nats_js_delete_stream': {
      const name = String(args?.name ?? '')
      demoNatsStreams = demoNatsStreams.filter((s) => s.name !== name) // real removal
      return ok(null)
    }
    case 'nats_js_purge_stream':
    case 'nats_js_create_consumer':
    case 'nats_js_delete_consumer':
    case 'nats_js_delete_message':
    case 'nats_obj_create': {
      const b = String(args?.bucket)
      if (natsDemoObjects.has(b)) return Promise.reject(`bucket "${b}" already exists`)
      natsDemoObjects.set(b, [])
      return ok(null)
    }
    case 'nats_obj_delete_bucket':
      natsDemoObjects.delete(String(args?.bucket))
      return ok(null)
    case 'nats_obj_put_file': {
      const list = natsDemoObjects.get(String(args?.bucket))
      if (list) list.push({ name: String(args?.name), size: 4096, chunks: 1 })
      return ok(null)
    }
    case 'nats_obj_get_file':
      return ok(null)
    case 'nats_obj_delete': {
      const b = String(args?.bucket)
      natsDemoObjects.set(b, (natsDemoObjects.get(b) ?? []).filter((o) => o.name !== String(args?.name)))
      return ok(null)
    }
    case 'nats_obj_buckets':
      return ok([...natsDemoObjects.keys()])
    case 'nats_obj_list':
      return ok([...(natsDemoObjects.get(String(args?.bucket)) ?? [])])
    case 'kafka_cluster':
      return ok({
        brokers: [
          { id: 1, host: 'kafka-1', port: 9092 },
          { id: 2, host: 'kafka-2', port: 9092 },
          { id: 3, host: 'kafka-3', port: 9092 },
        ],
        controller_id: 1,
        topic_count: 2,
        partition_count: 18,
      })
    case 'kafka_topics': {
      const copy = demoKafkaTopics.map((t) => ({ ...t, partitions: t.partitions.map((p) => ({ ...p })) }))
      // e2e seam: one partition of `payments` has a copy that fell behind (broker 3)
      // e2e seam: `?kafkaTopics=5000` adds that many one-partition topics, to exercise the
      // workspace table's virtual scrolling and keyboard on a large cluster
      const extra = bigParam('kafkaTopics')
      for (let i = 0; i < extra; i++) {
        const n = (i * 7919) % 50000
        copy.push({ name: `topic-${String(i).padStart(5, '0')}`, internal: false, partitions: [{ id: 0, leader: 1, replicas: [1, 2, 3], isr: [1, 2, 3], low: 0, high: n, lag: n }] })
      }
      if (hasParam('kafkaMissingCopies')) {
        const p1 = copy.find((t) => t.name === 'payments')?.partitions[1]
        if (p1) p1.isr = p1.replicas.filter((r) => r !== 3)
      }
      return ok(copy)
    }
    case 'kafka_create_topic': {
      const name = String(args?.name ?? '')
      const parts = Math.max(1, Number(args?.partitions ?? 1))
      if (name && !demoKafkaTopics.some((t) => t.name === name)) {
        demoKafkaTopics = [
          ...demoKafkaTopics,
          { name, internal: false, partitions: Array.from({ length: parts }, (_, i) => ({ id: i, leader: (i % 3) + 1, replicas: [1], isr: [1], low: 0, high: 0, lag: 0 })) },
        ]
      }
      return ok(null)
    }
    case 'kafka_set_partitions': {
      // mirrors the driver: only ever adds partitions, refuses a decrease / no-op
      const t = demoKafkaTopics.find((x) => x.name === String(args?.name ?? ''))
      const wanted = Number(args?.partitions ?? 0)
      if (!t) return Promise.reject(`topic '${args?.name}' not found`)
      const cur = t.partitions.length
      if (wanted < 1) return Promise.reject('A topic needs at least 1 partition.')
      if (wanted < cur) return Promise.reject(`Kafka cannot reduce partitions — this topic has ${cur}. To get fewer, create a new topic with the count you want and move the data.`)
      if (wanted === cur) return Promise.reject(`The topic already has ${cur} partition${cur === 1 ? '' : 's'}.`)
      for (let i = cur; i < wanted; i++) t.partitions.push({ id: i, leader: (i % 3) + 1, replicas: [1], isr: [1], low: 0, high: 0, lag: 0 })
      return ok(cur)
    }
    case 'kafka_delete_topic': {
      const name = String(args?.name ?? '')
      demoKafkaTopics = demoKafkaTopics.filter((t) => t.name !== name) // real removal
      return ok(null)
    }
    case 'kafka_fetch_page': {
      // one bounded window of the (fake) log, mirroring the driver's paging contract
      const t = demoKafkaTopics.find((x) => x.name === String(args?.topic ?? ''))
      const limit = Math.max(1, Number(args?.limit ?? 100))
      const until = Number(args?.until ?? -1)
      const low = t ? Math.min(...t.partitions.map((p) => p.low)) : 0
      const high = t ? Math.max(...t.partitions.map((p) => p.high)) : 0
      // fake log: offset o was written at T0 - (high - o) seconds
      const fromTime = args?.fromTime == null ? null : Number(args.fromTime)
      let end = until < 0 ? high : Math.min(until, high)
      let start = Math.max(low, end - limit)
      if (fromTime != null) {
        start = Math.min(high, Math.max(low, high - Math.ceil((DEMO_KAFKA_T0 - fromTime) / 1000)))
        end = Math.min(high, start + limit)
      }
      const msgs = []
      // ?kafkaBinary=1: every 5th record is binary (not valid UTF-8) and carries a header
      const binaryDemo = hasParam('kafkaBinary')
      for (let o = end - 1; o >= start; o--) {
        const binary = binaryDemo && o % 5 === 0
        msgs.push({
          conn_id: String(args?.connId ?? ''),
          partition: 0,
          offset: o,
          timestamp: DEMO_KAFKA_T0 - (high - o) * 1000,
          key: `019fd5ea-6d1a-729c-8bf2-${String(o).padStart(12, '0')}`,
          value: binary ? '\uFFFD\u0000\u0001\uFFFD' : JSON.stringify({ messageId: `019fd5ea-${o}`, seq: o }),
          ...(binary ? { value_b64: btoa(String.fromCharCode(0xff, 0x00, 0x01, 0xfe)) } : {}),
          headers: binary ? [['content-type', 'application/octet-stream']] : [],
        })
      }
      return ok({
        msgs,
        retained: Math.max(0, high - low),
        window_start: start,
        has_older: start > low,
        at_newest: end >= high,
      })
    }
    case 'kafka_purge_topic':
    case 'kafka_delete_records':
    case 'kafka_consume':
    case 'kafka_stop_consume':
      return ok(null)
    case 'kafka_produce':
      return ok({ partition: 0, offset: 15201 })
    case 'kafka_topic_configs': {
      const own = demoKafkaTopicConfig[String(args?.topic ?? '')] ?? {}
      const defaults: Record<string, string> = {
        'cleanup.policy': 'delete',
        'retention.ms': '604800000',
        'retention.bytes': '-1',
        'max.message.bytes': '1048588',
        'min.insync.replicas': '1',
        'segment.bytes': '1073741824',
      }
      return ok(
        Object.keys({ ...defaults, ...own })
          .sort()
          .map((name) => ({
            name,
            value: own[name] ?? defaults[name] ?? null,
            source: name in own ? 'topic' : name === 'max.message.bytes' ? 'broker' : 'default',
            is_default: !(name in own),
            is_read_only: false,
            is_sensitive: false,
          })),
      )
    }
    case 'kafka_alter_topic_configs': {
      const topic = String(args?.topic ?? '')
      const changes = (args?.changes ?? {}) as Record<string, string | null>
      const own = { ...(demoKafkaTopicConfig[topic] ?? {}) }
      for (const [k, v] of Object.entries(changes)) {
        if (k === 'retention.ms' && v != null && !/^-?\d+$/.test(v)) return Promise.reject(`Invalid value ${v} for configuration retention.ms`)
        if (v == null) delete own[k]
        else own[k] = v
      }
      demoKafkaTopicConfig[topic] = own
      return ok(null)
    }
    case 'kafka_delete_group': {
      const group = String(args?.group ?? '')
      if (group === 'payment-processor' || group === 'search-indexer')
        return Promise.reject('The group still has running consumers. Stop them, then delete the group.')
      demoKafkaDeletedGroups.add(group)
      return ok(null)
    }
    case 'kafka_offsets_for_time': {
      const t = demoKafkaTopics.find((x) => x.name === String(args?.topic ?? ''))
      const ts = Number(args?.ts ?? 0)
      return ok(
        (t?.partitions ?? []).map((p) => {
          const off = p.high - Math.ceil((DEMO_KAFKA_T0 - ts) / 1000)
          return [p.id, off >= p.high ? null : Math.max(p.low, off)]
        }),
      )
    }
    case 'kafka_consumer_groups':
      return ok([
        { name: 'payment-processor', state: 'Stable', protocol: 'range', topics: ['payments'], members: [
          { member_id: 'consumer-1-abc', client_id: 'svc-payments', host: '/10.0.1.20' },
          { member_id: 'consumer-2-def', client_id: 'svc-payments', host: '/10.0.1.21' },
        ] },
        { name: 'audit-log', state: 'Empty', protocol: '', topics: [], members: [] },
        { name: 'search-indexer', state: 'Stable', protocol: 'range', topics: ['orders'], members: [
          { member_id: 'consumer-9-xyz', client_id: 'svc-search', host: '/10.0.1.30' },
        ] },
      ].filter((g) => !demoKafkaDeletedGroups.has(g.name)))
    case 'kafka_group_topic_lag':
    case 'kafka_group_lag':
    {
      // each group sits somewhere else on the log (audit-log has caught up on p0);
      // a position moved by the workspace (kafka_reset_offset) overrides the fixture
      const group = String(args?.group ?? '')
      const rows =
        group === 'audit-log'
          ? [
              { topic: 'payments', partition: 0, committed: 15400, high: 15400, lag: 0 },
              { topic: 'payments', partition: 1, committed: 15301, high: 15301, lag: 0 },
            ]
          : [
              { topic: 'payments', partition: 0, committed: 15100, high: 15200, lag: 100 },
              { topic: 'payments', partition: 1, committed: 15290, high: 15301, lag: 11 },
              { topic: 'payments', partition: 2, committed: 15400, high: 15400, lag: 0 },
            ]
      const moved = demoKafkaCommits[group] ?? {}
      return ok(
        rows.map((r) => {
          const c = moved[`${r.topic}:${r.partition}`]
          return c == null ? r : { ...r, committed: c, lag: Math.max(0, r.high - c) }
        }),
      )
    }
    case 'kafka_reset_offset': {
      const group = String(args?.group ?? '')
      if (group === 'payment-processor' || group === 'search-indexer')
        return Promise.reject('reset offset error (group active?): the group has running consumers')
      demoKafkaCommits[group] = { ...(demoKafkaCommits[group] ?? {}), [`${args?.topic}:${args?.partition}`]: Number(args?.offset ?? 0) }
      return ok(null)
    }
    case 'kafka_sr_subjects':
      return ok([
        { name: 'enrollment.events-value', fmt: 'AVRO', latest: 3, compat: 'BACKWARD' },
        { name: 'grade.posted-value', fmt: 'AVRO', latest: 2, compat: 'FULL' },
        { name: 'payment.received-value', fmt: 'PROTOBUF', latest: 1, compat: 'BACKWARD' },
        { name: 'attendance.scan-value', fmt: 'JSON', latest: 2, compat: 'NONE' },
      ])
    case 'kafka_sr_versions': {
      const subj = (args?.subject as string) ?? ''
      const vers: Record<string, number[]> = {
        'enrollment.events-value': [1, 2, 3],
        'grade.posted-value': [1, 2],
        'payment.received-value': [1],
        'attendance.scan-value': [1, 2],
      }
      return ok(vers[subj] ?? [1])
    }
    case 'kafka_sr_schema': {
      const a = { subject: (args?.subject as string) ?? '', version: (args?.version as number) ?? 1 }
      const reg: Record<string, { fmt: string; compat: string; schema: string }> = {
        'enrollment.events-value': {
          fmt: 'AVRO', compat: 'BACKWARD',
          schema: '{\n  "type": "record",\n  "name": "EnrollmentEvent",\n  "namespace": "edu.greenfield.sis",\n  "fields": [\n    { "name": "student_id", "type": "long" },\n    { "name": "course_code", "type": "string" },\n    { "name": "action", "type": { "type": "enum", "name": "Action", "symbols": ["enroll","drop","waitlist"] } },\n    { "name": "term", "type": "string" },\n    { "name": "ts", "type": { "type": "long", "logicalType": "timestamp-millis" } }\n  ]\n}',
        },
        'grade.posted-value': {
          fmt: 'AVRO', compat: 'FULL',
          schema: '{\n  "type": "record",\n  "name": "GradePosted",\n  "namespace": "edu.greenfield.sis",\n  "fields": [\n    { "name": "student_id", "type": "long" },\n    { "name": "course_id", "type": "long" },\n    { "name": "grade", "type": "string" },\n    { "name": "posted_at", "type": { "type": "long", "logicalType": "timestamp-millis" } }\n  ]\n}',
        },
        'payment.received-value': {
          fmt: 'PROTOBUF', compat: 'BACKWARD',
          schema: 'syntax = "proto3";\npackage edu.greenfield.finance;\n\nmessage PaymentReceived {\n  int64 student_id = 1;\n  double amount = 2;\n  string method = 3;\n  int64 ts = 4;\n}',
        },
        'attendance.scan-value': {
          fmt: 'JSON', compat: 'NONE',
          schema: '{\n  "$schema": "http://json-schema.org/draft-07/schema#",\n  "title": "AttendanceScan",\n  "type": "object",\n  "properties": {\n    "student_id": { "type": "integer" },\n    "device": { "type": "string" },\n    "status": { "enum": ["present","late","absent"] }\n  },\n  "required": ["student_id","status"]\n}',
        },
      }
      const r = reg[a.subject] ?? reg['enrollment.events-value']
      return ok({ subject: a.subject, version: a.version, id: 1000 + a.version, fmt: r.fmt, schema: r.schema, compat: r.compat })
    }
    // ---- Cassandra (Phase 4b) ----
    case 'cql_exec': {
      const cql = String((args?.cql as string) ?? '').toLowerCase()
      const pageToken = (args?.pageToken as string | undefined) ?? undefined
      // User Manager (U7): LIST ROLES / LIST ALL PERMISSIONS OF … + CREATE/ALTER/
      // DROP/GRANT/REVOKE ROLE fixtures.
      if (cql.startsWith('list roles') && !cql.includes(' of ')) {
        return ok({ ok: true, result: { cols: [['role', 'text'], ['super', 'boolean'], ['login', 'boolean'], ['options', 'text']], rows: [
          { role: 'cassandra', super: true, login: true, options: '{}' },
          { role: 'app_role', super: false, login: true, options: '{}' },
          { role: 'analysts', super: false, login: false, options: '{}' },
        ], total: 3 }, duration_ms: 2, warnings: [] })
      }
      if (cql.startsWith('list all permissions')) {
        return ok({ ok: true, result: { cols: [['role', 'text'], ['username', 'text'], ['resource', 'text'], ['permission', 'text']], rows: [
          { role: 'app_role', username: 'app_role', resource: '<keyspace app_keyspace>', permission: 'SELECT' },
        ], total: 1 }, duration_ms: 2, warnings: [] })
      }
      if (/^(create|alter|drop)\s+role\b/.test(cql) || /^(grant|revoke)\b/.test(cql)) {
        return ok({ ok: true, duration_ms: 2, warnings: [] })
      }
      // JOIN/subquery đã bị lint chặn ở editor; ở đây engine cũng từ chối rõ.
      if (/\bjoin\b/.test(cql)) {
        return ok({
          ok: false,
          error: { message: 'CQL does not support JOIN', detail: 'InvalidRequest' },
          duration_ms: 1,
          warnings: [],
        })
      }
      // WHERE trên cột không-index thiếu ALLOW FILTERING → lỗi từ "driver".
      if (/where/.test(cql) && /\bname\s*=/.test(cql) && !/allow\s+filtering/.test(cql)) {
        return ok({
          ok: false,
          error: {
            message:
              'Cannot execute this query as it might involve data filtering... use ALLOW FILTERING',
            detail: 'InvalidRequest',
          },
          duration_ms: 2,
          warnings: [],
        })
      }
      // Page 1 (no token) → 25 rows + a next-page token; page 2 (token present) →
      // 25 more rows and NO token (paging terminates), so "Load next page" resolves.
      const base = pageToken ? 25 : 0
      const rows = Array.from({ length: 25 }, (_, k) => {
        const i = base + k
        return {
          student_id: `s${1000 + i}`,
          email: `student.${i}@student.greenfield.edu`,
          name: `Student ${i}`,
          grade_level: 9 + (i % 4),
          created_at: '2026-05-01T08:00:00+00:00',
        }
      })
      const warnings = /allow\s+filtering/.test(cql)
        ? ['Query uses ALLOW FILTERING and may be slow (full cluster scan)']
        : []
      return ok({
        ok: true,
        result: {
          cols: [
            ['student_id', 'Uuid'],
            ['email', 'Text'],
            ['name', 'Text'],
            ['grade_level', 'Int'],
            ['created_at', 'Timestamp'],
          ],
          rows,
          total: rows.length,
        },
        duration_ms: 12,
        next_page: pageToken ? undefined : 'DEMO_PAGE_2',
        warnings,
      })
    }
    case 'cassandra_server_info':
      return ok(
        isScyllaDemo(args)
          ? { flavor: 'scylla', version: '6.2.3-0.20250119.bff9ddde1283', tablets_enabled: true }
          : { flavor: 'cassandra', version: '4.1.3' },
      )
    case 'cassandra_keyspaces':
      return ok(['campus_ks', 'library_ks'])
    case 'cassandra_tree':
      if (isScyllaDemo(args)) return ok(scyllaDemoTree(String((args?.keyspace as string) ?? 'campus_ks')))
      return ok({
        keyspace: String((args?.keyspace as string) ?? 'campus_ks'),
        replication: "{ 'class': 'NetworkTopologyStrategy', 'dc1': '3' }",
        tables: [
          {
            name: 'students_by_id',
            columns: [
              { name: 'student_id', data_type: 'uuid', kind: 'partition_key', clustering_order: '', position: 0 },
              { name: 'email', data_type: 'text', kind: 'regular', clustering_order: '', position: -1 },
              { name: 'name', data_type: 'text', kind: 'regular', clustering_order: '', position: -1 },
              { name: 'grade_level', data_type: 'int', kind: 'regular', clustering_order: '', position: -1 },
              { name: 'created_at', data_type: 'timestamp', kind: 'regular', clustering_order: '', position: -1 },
            ],
          },
          {
            name: 'grades_by_student',
            columns: [
              { name: 'student_id', data_type: 'uuid', kind: 'partition_key', clustering_order: '', position: 0 },
              { name: 'term_course', data_type: 'text', kind: 'clustering', clustering_order: 'asc', position: 0 },
              { name: 'grade', data_type: 'text', kind: 'regular', clustering_order: '', position: -1 },
              { name: 'points', data_type: 'decimal', kind: 'regular', clustering_order: '', position: -1 },
            ],
          },
          {
            name: 'sessions',
            columns: [
              { name: 'session_id', data_type: 'uuid', kind: 'partition_key', clustering_order: '', position: 0 },
              { name: 'student_id', data_type: 'uuid', kind: 'regular', clustering_order: '', position: -1 },
              { name: 'last_seen', data_type: 'timestamp', kind: 'regular', clustering_order: '', position: -1 },
            ],
          },
        ],
        views: [{ name: 'students_by_email', base_table: 'students_by_id' }],
        types: [{ name: 'address', fields: [['street', 'text'], ['city', 'text']] }],
        functions: [{ name: 'avg_state', kind: 'function', signature: 'avg_state(double, double)' }],
        indexes: [{ name: 'grades_grade_idx', table: 'grades_by_student', kind: 'COMPOSITES', target: 'grade' }],
      })
    case 'cassandra_ring':
      return ok([
        { host: '10.0.5.1', dc: 'dc1', rack: 'rack1', state: 'UN', load: '256 tokens', owns: '33.3%', version: '4.1.3' },
        { host: '10.0.5.2', dc: 'dc1', rack: 'rack2', state: 'UN', load: '256 tokens', owns: '33.3%', version: '4.1.3' },
        { host: '10.0.5.3', dc: 'dc2', rack: 'rack1', state: 'UN', load: '256 tokens', owns: '33.4%', version: '4.1.3' },
      ])
    case 'cassandra_table_ddl':
      return ok(
        'CREATE TABLE campus_ks.grades_by_student (\n  student_id uuid,\n  term_course text,\n  grade text,\n  points decimal,\n  PRIMARY KEY ((student_id), term_course)\n)\nWITH CLUSTERING ORDER BY (term_course ASC);',
      )
    case 'cassandra_object_ddl': {
      const kind = String((args?.kind as string) ?? 'table')
      const nm = String((args?.name as string) ?? 'obj')
      const ks = String((args?.keyspace as string) ?? 'campus_ks')
      if (kind === 'type') return ok(`CREATE TYPE ${ks}.${nm} (\n  street text,\n  city text\n);`)
      if (kind === 'view')
        return ok(
          `CREATE MATERIALIZED VIEW ${ks}.${nm} AS\nSELECT student_id, email\nFROM ${ks}.students_by_id\nWHERE email IS NOT NULL AND student_id IS NOT NULL\nPRIMARY KEY ((email), student_id);`,
        )
      if (kind === 'index') return ok(`CREATE INDEX ${nm} ON ${ks}.grades_by_student (grade);`)
      if (kind === 'function')
        return ok(`CREATE FUNCTION ${ks}.${nm} (s text)\n  CALLED ON NULL INPUT\n  RETURNS text\n  LANGUAGE java\n  AS $$ return s; $$;`)
      return ok(
        `CREATE TABLE ${ks}.${nm} (\n  student_id uuid,\n  email text,\n  PRIMARY KEY ((student_id))\n);`,
      )
    }
    case 'cassandra_columns':
      // Mirrors the demo `cql_exec` result for students_by_id so the editable grid
      // targets a real primary key (student_id).
      return ok([
        { name: 'student_id', data_type: 'uuid', kind: 'partition_key', clustering_order: '', position: 0 },
        { name: 'email', data_type: 'text', kind: 'regular', clustering_order: '', position: -1 },
        { name: 'name', data_type: 'text', kind: 'regular', clustering_order: '', position: -1 },
        { name: 'grade_level', data_type: 'int', kind: 'regular', clustering_order: '', position: -1 },
        { name: 'created_at', data_type: 'timestamp', kind: 'regular', clustering_order: '', position: -1 },
      ])
    case 'explain_plan': {
      const actual = !!(args?.actual as boolean)
      const epCid = String(args?.connId ?? '').split(/::|#/)[0]
      const epSys = DEMO_PROFILES.find((p) => p.id === epCid)?.system ?? 'postgres'
      // Cassandra has no planner → tracing (diagnostics), not a cost-based plan.
      if (epSys === 'cassandra') {
        return ok({
          system: 'cassandra',
          mode: 'tracing',
          root: {
            operation: 'SeqScan',
            native_op: 'CQL Read',
            extra: { activity: 'Execute CQL query' },
            is_hotspot: true,
            children: [
              { operation: 'TraceEvent', native_op: 'Parsing CQL query', actual_time_ms: 0.05, extra: { source: '10.0.5.3' }, is_hotspot: false, children: [] },
              { operation: 'TraceEvent', native_op: 'Scanning all ranges (ALLOW FILTERING)', actual_time_ms: 4.2, extra: { source: '10.0.5.3' }, is_hotspot: false, children: [] },
            ],
          },
          summary: { total_time_ms: 4.2, warnings: ['ALLOW FILTERING: scans all partitions (no partition key) — expensive'] },
          raw: '50us 10.0.5.3 Parsing CQL query\n4200us 10.0.5.3 Scanning all ranges (ALLOW FILTERING)',
        })
      }
      return ok({
        system: 'postgres',
        mode: actual ? 'actual' : 'estimated',
        root: {
          operation: 'HashJoin',
          native_op: 'Hash Join',
          estimated_rows: 214,
          actual_rows: actual ? 214 : undefined,
          estimated_cost: 512.4,
          cost_pct: 24.2,
          actual_time_ms: actual ? 8.2 : undefined,
          extra: { 'Hash Cond': '(e.student_id = s.id)' },
          is_hotspot: false,
          children: [
            {
              operation: 'SeqScan',
              native_op: 'Seq Scan',
              estimated_rows: 50000,
              actual_rows: actual ? 48210 : undefined,
              estimated_cost: 380.0,
              cost_pct: 74.2,
              extra: { 'Relation Name': 'enrollments', Filter: "(status = 'active')" },
              is_hotspot: true,
              children: [],
            },
            {
              operation: 'IndexScan',
              native_op: 'Index Scan',
              estimated_rows: 1,
              estimated_cost: 8.3,
              cost_pct: 1.6,
              extra: { 'Index Name': 'students_pkey' },
              is_hotspot: false,
              children: [],
            },
          ],
        },
        summary: {
          total_cost: 512.4,
          total_time_ms: actual ? 8.2 : undefined,
          warnings: ['Seq Scan on enrollments (~50000 rows)'],
        },
        missing_index: {
          impact_pct: 92.5,
          table: 'enrollments',
          ddl: 'CREATE INDEX ix_enrollments_status ON enrollments (status);',
          reason: 'A selective filter on status has no supporting index.',
        },
        raw: '[{"Plan":{"Node Type":"Hash Join","Total Cost":512.4,"Plan Rows":214}}]',
      })
    }
    case 'explain_capability': {
      const cid = String(args?.connId ?? '').split(/::|#/)[0]
      const sys = DEMO_PROFILES.find((p) => p.id === cid)?.system ?? 'postgres'
      const cap = (system: string) => {
        switch (system) {
          case 'postgres':
          case 'mariadb':
          case 'mysql':
          case 'mssql':
          case 'oracle':
            // Oracle: EXPLAIN PLAN + DBMS_XPLAN (actual via GATHER_PLAN_STATISTICS)
            return { has_planner: true, supports_actual: true, actual_kind: 'analyze', cost_basis: 'cost' }
          case 'sqlite':
          case 'clickhouse':
            return { has_planner: true, supports_actual: false, actual_kind: 'none', cost_basis: 'rows_proxy' }
          case 'cassandra':
            return { has_planner: false, supports_actual: true, actual_kind: 'tracing', cost_basis: 'duration' }
          default:
            return { has_planner: false, supports_actual: false, actual_kind: 'none', cost_basis: 'none' }
        }
      }
      return ok(cap(sys))
    }
    case 'ch_dictionaries':
      return ok(['geo_regions', 'user_agents'])
    case 'ch_table_meta': {
      const tbl = (args?.table as string) ?? 'lms_events'
      return ok({
        engine: 'MergeTree',
        engine_full: 'MergeTree PARTITION BY toYYYYMM(event_date) ORDER BY (event_type, student_id) TTL event_date + toIntervalDay(90) SETTINGS index_granularity = 8192',
        partition_key: 'toYYYYMM(event_date)',
        sorting_key: 'event_type, student_id',
        create_sql: `CREATE TABLE analytics.${tbl} (event_date Date, event_type LowCardinality(String)) ENGINE = MergeTree PARTITION BY toYYYYMM(event_date) ORDER BY (event_type, student_id) TTL event_date + toIntervalDay(90) DELETE, event_date + toIntervalDay(30) TO VOLUME 'cold' SETTINGS index_granularity = 8192`,
        ttl_rules: [
          { expr: 'event_date + toIntervalDay(90)', action: 'DELETE', human: 'Delete data when: event_date + toIntervalDay(90)' },
          { expr: 'event_date + toIntervalDay(30)', action: 'MOVE', human: "Move part to disk/volume when: event_date + toIntervalDay(30) (TO VOLUME 'cold')" },
        ],
      })
    }
    // MongoDB query editor / collection viewer (browser & Playwright demo path).
    case 'mongo_users':
      return ok({ cols: [['user', 'text'], ['db', 'text'], ['roles', 'text'], ['mechanisms', 'text']], rows: [
        { user: 'app', db: 'appdb', roles: 'readWrite@appdb', mechanisms: 'SCRAM-SHA-256' },
        { user: 'analyst', db: 'appdb', roles: 'read@appdb', mechanisms: 'SCRAM-SHA-256' },
        { user: 'root', db: 'admin', roles: 'root@admin', mechanisms: 'SCRAM-SHA-256' },
      ], total: 3 })
    case 'mongo_roles':
      return ok({ cols: [['role', 'text'], ['db', 'text'], ['isBuiltin', 'text']], rows: [
        { role: 'read', db: String(args?.database ?? 'admin'), isBuiltin: true },
        { role: 'readWrite', db: String(args?.database ?? 'admin'), isBuiltin: true },
      ], total: 2 })
    case 'mongo_create_user':
    case 'mongo_change_password':
    case 'mongo_drop_user':
    case 'mongo_grant_roles':
    case 'mongo_revoke_roles':
      return ok(null)
    case 'mongo_exec': {
      const q = String(args?.query ?? '')
      if (/\.(insertOne|insertMany|updateOne|updateMany|deleteOne|deleteMany|createIndex|createCollection|renameCollection|drop)\s*\(/i.test(q))
        return ok({ ok: true, affected: 1, duration_ms: 3, warnings: [] })
      if (/countDocuments/i.test(q))
        return ok({ ok: true, result: { cols: [['count', 'long']], rows: [{ count: 2 }], total: 1 }, duration_ms: 2, warnings: [] })
      return ok({
        ok: true,
        result: {
          // userId = a UUID (binData subtype 04) and profile = a sub-document: both
          // reach the grid as JSON and are edited as Extended JSON
          cols: [['_id', 'objectId'], ['name', 'string'], ['age', 'int'], ['userId', 'binData'], ['profile', 'object']],
          rows: [
            {
              _id: { $oid: '507f1f77bcf86cd799439011' },
              name: 'Ann',
              age: 30,
              userId: { $binary: { base64: 'FMJmFTxSSFSJnmSUZXNk9g==', subType: '04' } },
              profile: { theme: 'dark' },
            },
            { _id: { $oid: '507f1f77bcf86cd799439012' }, name: 'Bob', age: 25, userId: null, profile: null },
          ],
          total: 2,
        },
        duration_ms: 4,
        warnings: [],
      })
    }
    default:
      return Promise.reject(new Error(`demo: command "${cmd}" not mocked yet`))
  }
}
