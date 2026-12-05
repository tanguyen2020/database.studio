import type { ConnectionProfile } from '$lib/types'
import { brandLabel } from '$lib/brand'

/** Where a connection points, as shown under its name: the file for embedded
 *  engines, otherwise host:port. */
export function connectionWhere(p: Pick<ConnectionProfile, 'system' | 'host' | 'port' | 'sqlite_path'>): string {
  return p.system === 'sqlite' || p.system === 'duckdb' ? p.sqlite_path || ':memory:' : `${p.host}:${p.port}`
}

/** Connections matching `query` (case-insensitive) on name, host:port / file,
 *  or engine name — order kept. Empty query → all. */
export function filterConnections<T extends ConnectionProfile>(list: T[], query: string): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return list
  return list.filter((p) => {
    const hay = `${p.name} ${connectionWhere(p)} ${brandLabel(p)} ${p.system}`.toLowerCase()
    return hay.includes(q)
  })
}
