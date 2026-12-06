import { describe, expect, it } from 'vitest'
import { addTable, flowPosition, laneOffsets, removeTable, visibleTables, relationshipFromConnection, resolveConnection, keyColumn, readableViewport, neighborsOf, type Rel } from './diagram'

const ALL = [{ name: 'a' }, { name: 'b' }, { name: 'c' }]

describe('visibleTables', () => {
  it('undefined → all tables', () => {
    expect(visibleTables(ALL, undefined)).toHaveLength(3)
  })
  it('subset → only listed tables, in source order', () => {
    expect(visibleTables(ALL, ['c', 'a']).map((t) => t.name)).toEqual(['a', 'c'])
  })
  it('empty array → nothing (blank canvas)', () => {
    expect(visibleTables(ALL, [])).toEqual([])
  })
})

describe('addTable', () => {
  it('all mode stays all (no-op)', () => {
    expect(addTable(undefined, 'a')).toBeUndefined()
  })
  it('subset unions the name once', () => {
    expect(addTable(['a'], 'b')).toEqual(['a', 'b'])
    expect(addTable(['a', 'b'], 'b')).toEqual(['a', 'b'])
  })
})

describe('removeTable', () => {
  it('all mode materializes to all-except', () => {
    expect(removeTable(undefined, ['a', 'b', 'c'], 'b')).toEqual(['a', 'c'])
  })
  it('subset drops the name', () => {
    expect(removeTable(['a', 'b'], ['a', 'b', 'c'], 'a')).toEqual(['b'])
  })
})

describe('keyColumn / resolveConnection (forgiving drop)', () => {
  const tables = [
    { name: 'orders', columns: [{ name: 'id', pk: true }, { name: 'user_id' }] },
    { name: 'users', columns: [{ name: 'id', pk: true }, { name: 'email' }] },
    { name: 'logs', columns: [{ name: 'ts' }, { name: 'msg' }] }, // no PK
  ]

  it('keyColumn → PK, else first column, else empty', () => {
    expect(keyColumn(tables, 'users')).toBe('id') // PK
    expect(keyColumn(tables, 'logs')).toBe('ts') // no PK → first column
    expect(keyColumn(tables, 'missing')).toBe('') // unknown table
  })

  it('anchor-less target (drop on the node body) fills the target PK', () => {
    // drag from orders.id, release anywhere on the users node → users.id
    const resolved = resolveConnection({ source: 'orders', target: 'users', sourceHandle: 'id', targetHandle: null }, tables)
    expect(resolved.targetHandle).toBe('id')
    expect(relationshipFromConnection(resolved, [], [])).toEqual({
      from_table: 'orders',
      from_column: 'id',
      to_table: 'users',
      to_column: 'id',
    })
  })

  it('both sides anchor-less → both default to their key columns', () => {
    const resolved = resolveConnection({ source: 'orders', target: 'logs', sourceHandle: null, targetHandle: null }, tables)
    expect(resolved.sourceHandle).toBe('id')
    expect(resolved.targetHandle).toBe('ts')
  })

  it('full-node drop target (__node__) is treated as anchor-less → key column', () => {
    const resolved = resolveConnection({ source: 'orders', target: 'users', sourceHandle: 'id', targetHandle: '__node__' }, tables)
    expect(resolved.targetHandle).toBe('id') // users PK
  })

  it('explicit column handles are kept as-is', () => {
    const resolved = resolveConnection({ source: 'orders', target: 'users', sourceHandle: 'user_id', targetHandle: 'email' }, tables)
    expect(resolved.sourceHandle).toBe('user_id')
    expect(resolved.targetHandle).toBe('email')
  })
})

describe('relationshipFromConnection (hand-drawn, Phase 3)', () => {
  const conn = (sh: string | null, th: string | null) => ({ source: 'orders', target: 'users', sourceHandle: sh, targetHandle: th })
  const existing: Rel[] = [{ from_table: 'orders', from_column: 'user_id', to_table: 'users', to_column: 'id' }]

  it('valid column→column connection → relationship', () => {
    expect(relationshipFromConnection(conn('customer_id', 'id'), [], [])).toEqual({
      from_table: 'orders',
      from_column: 'customer_id',
      to_table: 'users',
      to_column: 'id',
    })
  })
  it('missing column anchor (node-level drop) → null', () => {
    expect(relationshipFromConnection(conn(null, 'id'), [], [])).toBeNull()
    expect(relationshipFromConnection(conn('customer_id', null), [], [])).toBeNull()
  })
  it('duplicate of an existing schema FK → null', () => {
    expect(relationshipFromConnection(conn('user_id', 'id'), existing, [])).toBeNull()
  })
  it('duplicate of a pending relationship → null', () => {
    const pending: Rel[] = [{ from_table: 'orders', from_column: 'x', to_table: 'users', to_column: 'id' }]
    expect(relationshipFromConnection(conn('x', 'id'), [], pending)).toBeNull()
  })
  it('self-referencing table allowed when columns differ, rejected when identical', () => {
    const self = { source: 'employees', target: 'employees', sourceHandle: 'manager_id', targetHandle: 'id' }
    expect(relationshipFromConnection(self, [], [])).toEqual({
      from_table: 'employees',
      from_column: 'manager_id',
      to_table: 'employees',
      to_column: 'id',
    })
    expect(relationshipFromConnection({ ...self, targetHandle: 'manager_id' }, [], [])).toBeNull()
  })
})

describe('flowPosition', () => {
  it('subtracts pane origin + pan, divides by zoom', () => {
    const p = flowPosition(300, 200, { left: 100, top: 50 }, { x: 20, y: 10, zoom: 2 })
    // (300-100-20)/2 = 90 ; (200-50-10)/2 = 70
    expect(p).toEqual({ x: 90, y: 70 })
  })
  it('zoom 0 guarded to 1', () => {
    expect(flowPosition(110, 60, { left: 100, top: 50 }, { x: 0, y: 0, zoom: 0 })).toEqual({ x: 10, y: 10 })
  })
})

describe('laneOffsets', () => {
  const order = (_t: string, col: string) => ['id', 'student_id', 'course_id'].indexOf(col)

  it('a single line keeps the midpoint', () => {
    expect(laneOffsets([['e1', 'enrollments', 'student_id']], order)).toEqual({ e1: 0 })
  })

  it('lines leaving one table fan out around the midpoint in column order', () => {
    const l = laneOffsets(
      [
        ['b', 'enrollments', 'course_id'],
        ['a', 'enrollments', 'student_id'],
      ],
      order,
      14,
    )
    // the upper FK row gets the left lane → the two routes never cross
    expect(l).toEqual({ a: -7, b: 7 })
  })

  it('tables are laned independently', () => {
    const l = laneOffsets(
      [
        ['x', 't1', 'id'],
        ['y', 't2', 'id'],
        ['z', 't2', 'course_id'],
      ],
      order,
      10,
    )
    expect(l).toEqual({ x: 0, y: -5, z: 5 })
  })
})

describe('readableViewport', () => {
  it('centres a diagram that fits, without enlarging it past 100%', () => {
    const v = readableViewport({ x: 0, y: 0, width: 400, height: 200 }, { width: 1000, height: 600 })
    expect(v.zoom).toBe(1)
    expect(v.x).toBe(300)
    expect(v.y).toBe(200)
  })
  it('a big diagram keeps a readable zoom and opens at its top-left', () => {
    const v = readableViewport({ x: 100, y: 50, width: 4000, height: 3000 }, { width: 1000, height: 600 })
    expect(v.zoom).toBe(0.75)
    expect(v.x).toBe(32 - 100 * 0.75)
    expect(v.y).toBe(32 - 50 * 0.75)
  })
  it('shrinks only down to the readable zoom', () => {
    const v = readableViewport({ x: 0, y: 0, width: 1100, height: 500 }, { width: 1000, height: 600 })
    expect(v.zoom).toBeGreaterThanOrEqual(0.75)
    expect(v.zoom).toBeLessThan(1)
  })
})

describe('neighborsOf', () => {
  it('links both ends and skips self references', () => {
    expect(
      neighborsOf([
        { from_table: 'enrollments', to_table: 'students' },
        { from_table: 'enrollments', to_table: 'courses' },
        { from_table: 'tree', to_table: 'tree' },
      ]),
    ).toEqual({ enrollments: ['courses', 'students'], students: ['enrollments'], courses: ['enrollments'] })
  })
})
