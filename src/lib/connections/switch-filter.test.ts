import { describe, expect, it } from 'vitest'
import { connectionWhere, filterConnections } from './switch-filter'
import type { ConnectionProfile } from '$lib/types'

const mk = (o: Partial<ConnectionProfile>) => ({ id: o.name, name: 'x', system: 'postgres', host: 'h', port: 5432, ...o }) as ConnectionProfile

describe('switch connection filter', () => {
  const list = [
    mk({ name: '10.16.71.8', host: '127.0.0.1', port: 5432 }),
    mk({ name: 'MegaSIS-Test', system: 'mssql', host: '10.16.71.4', port: 1433 }),
    mk({ name: 'Redis-test', system: 'redis', host: '127.0.0.1', port: 6379 }),
    mk({ name: 'local file', system: 'sqlite', sqlite_path: 'C:/data/app.db' }),
  ]
  it('matches name, host:port, file and engine, keeps order', () => {
    expect(filterConnections(list, '').length).toBe(4)
    expect(filterConnections(list, 'mega').map((p) => p.name)).toEqual(['MegaSIS-Test'])
    expect(filterConnections(list, ':6379').map((p) => p.name)).toEqual(['Redis-test'])
    expect(filterConnections(list, '10.16.71').map((p) => p.name)).toEqual(['10.16.71.8', 'MegaSIS-Test'])
    expect(filterConnections(list, 'sql server').map((p) => p.name)).toEqual(['MegaSIS-Test'])
    expect(filterConnections(list, 'app.db').map((p) => p.name)).toEqual(['local file'])
    expect(filterConnections(list, 'nope')).toEqual([])
  })
  it('shows the file for embedded engines, host:port otherwise', () => {
    expect(connectionWhere(list[3])).toBe('C:/data/app.db')
    expect(connectionWhere(mk({ system: 'duckdb', sqlite_path: '' }))).toBe(':memory:')
    expect(connectionWhere(list[1])).toBe('10.16.71.4:1433')
  })
})
