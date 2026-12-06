// What a connection row shows after its name — one line, only when it adds something.
//
// Connections are often named after their address (`10.16.71.8`), so a second line
// repeating `10.16.71.8:5432` under the name is pure noise. The rules:
//   - two connections of the same engine share a name and point at different databases
//     → show the database (that is what tells them apart)
//   - the name already contains the host → show nothing
//   - an SSH connection to a loopback address (127.0.0.1 on the bastion) → show nothing;
//     the real route (via SSH host) is in the tooltip
//   - otherwise → the address (host:port, or the file for SQLite / DuckDB)
// Status text (Connecting… / Couldn't connect) is handled by the row and always wins.

import type { ProfilePublic } from '$lib/types'

type RowProfile = Pick<ProfilePublic, 'name' | 'system' | 'host' | 'port' | 'database' | 'sqlite_path' | 'ssh'>

const FILE_SYSTEMS = new Set(['sqlite', 'duckdb'])
const LOOPBACK = /^(127\.\d+\.\d+\.\d+|localhost|::1|\[::1\])$/i

export function rowAddress(p: RowProfile): string {
  if (FILE_SYSTEMS.has(p.system)) return p.sqlite_path || ':memory:'
  return p.port ? `${p.host}:${p.port}` : p.host
}

export function viaSsh(p: RowProfile): boolean {
  return !!p.ssh?.enabled
}

const norm = (s: string | undefined | null) => (s ?? '').trim().toLowerCase()

/** The text after the name, or null when the name already says it all. */
export function rowDetail(p: RowProfile, all: readonly RowProfile[]): string | null {
  const name = norm(p.name)
  const db = norm(p.database)
  const twins = all.filter((o) => o !== p && o.system === p.system && norm(o.name) === name)
  if (db && twins.some((o) => norm(o.database) !== db)) return p.database!.trim()
  if (FILE_SYSTEMS.has(p.system)) return name.includes(norm(p.sqlite_path)) && p.sqlite_path ? null : rowAddress(p)
  const host = norm(p.host)
  if (!host) return null
  if (name.includes(host)) return null
  if (viaSsh(p) && LOOPBACK.test(host)) return null
  return rowAddress(p)
}

/** Full route for the tooltip — everything the compact row leaves out. */
export function rowTooltip(p: RowProfile, engine: string): string {
  const parts = [engine, rowAddress(p)]
  if (!FILE_SYSTEMS.has(p.system) && p.database?.trim()) parts.push(`database ${p.database.trim()}`)
  if (viaSsh(p)) {
    const s = p.ssh
    parts.push(`via SSH ${s.user ? `${s.user}@` : ''}${s.host}${s.port && s.port !== 22 ? `:${s.port}` : ''}`)
  }
  return parts.join(' · ')
}
