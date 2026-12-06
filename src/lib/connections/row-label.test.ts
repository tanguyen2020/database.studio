import { describe, expect, it } from 'vitest'
import { rowAddress, rowDetail, rowTooltip } from './row-label'

const ssh = (enabled: boolean, host = 'bastion', user = 'ops', port = 22) => ({
  enabled,
  host,
  port,
  user,
  auth: 'key' as const,
  key_path: '',
})
const pg = (name: string, host: string, extra: Record<string, unknown> = {}) => ({
  name,
  system: 'postgres' as const,
  host,
  port: 5432,
  database: 'app',
  sqlite_path: '',
  ssh: ssh(false),
  ...extra,
})

describe('connection row detail', () => {
  it('hides the address when the name already is the host', () => {
    const p = pg('10.16.71.13', '10.16.71.13')
    expect(rowDetail(p, [p])).toBeNull()
  })

  it('shows the address when the name says something else', () => {
    const p = pg('Reporting', '10.0.3.4')
    expect(rowDetail(p, [p])).toBe('10.0.3.4:5432')
  })

  it('tells two connections with the same name apart by database', () => {
    const a = pg('10.16.72.2', '10.16.72.2', { database: 'sis' })
    const b = pg('10.16.72.2', '10.16.72.2', { database: 'lms' })
    expect(rowDetail(a, [a, b])).toBe('sis')
    expect(rowDetail(b, [a, b])).toBe('lms')
  })

  it('does not repeat the address of same-named connections that tell nothing apart', () => {
    // same name, same database (or none): the address would only repeat the name
    const a = pg('10.16.79.17', '10.16.79.17', { database: '' })
    const b = pg('10.16.79.17', '10.16.79.17', { database: '' })
    expect(rowDetail(a, [a, b])).toBeNull()
    // same name on another engine is not a twin (its own engine group says which)
    const r = { ...pg('10.16.89.5', '10.16.89.5'), system: 'redis' as const, port: 6379 }
    const p = pg('10.16.89.5', '10.16.89.5')
    expect(rowDetail(p, [p, r])).toBeNull()
  })

  it('drops the loopback address of an SSH connection (the tooltip has the route)', () => {
    const p = pg('10.16.71.8', '127.0.0.1', { ssh: ssh(true) })
    expect(rowDetail(p, [p])).toBeNull()
    const q = pg('Prod', '10.0.1.5', { ssh: ssh(true) })
    expect(rowDetail(q, [q])).toBe('10.0.1.5:5432')
  })

  it('shows the file for SQLite / DuckDB', () => {
    const p = { ...pg('Local SQLite', ''), system: 'sqlite' as const, port: 0, sqlite_path: '/data/attendance.db' }
    expect(rowAddress(p)).toBe('/data/attendance.db')
    expect(rowDetail(p, [p])).toBe('/data/attendance.db')
  })

  it('puts the whole route in the tooltip', () => {
    const p = pg('10.16.71.8', '127.0.0.1', { ssh: ssh(true, '10.16.71.8', 'deploy', 2222) })
    expect(rowTooltip(p, 'PostgreSQL')).toBe('PostgreSQL · 127.0.0.1:5432 · database app · via SSH deploy@10.16.71.8:2222')
  })
})
