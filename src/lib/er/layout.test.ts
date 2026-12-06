import { describe, expect, it } from 'vitest'
import { layoutDiagram, type LayoutBox } from './layout'

const box = (id: string, h = 160, w = 220): LayoutBox => ({ id, w, h })

function overlaps(pos: Record<string, { x: number; y: number }>, boxes: LayoutBox[]): string[] {
  const out: string[] = []
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]
      const b = boxes[j]
      const pa = pos[a.id]
      const pb = pos[b.id]
      if (pa.x < pb.x + b.w && pb.x < pa.x + a.w && pa.y < pb.y + b.h && pb.y < pa.y + a.h) out.push(`${a.id}/${b.id}`)
    }
  return out
}

function extent(pos: Record<string, { x: number; y: number }>, boxes: LayoutBox[]) {
  const xs = boxes.map((b) => pos[b.id].x)
  const ys = boxes.map((b) => pos[b.id].y)
  const w = Math.max(...boxes.map((b) => pos[b.id].x + b.w)) - Math.min(...xs)
  const h = Math.max(...boxes.map((b) => pos[b.id].y + b.h)) - Math.min(...ys)
  return { w, h }
}

describe('layoutDiagram', () => {
  it('lays related tables out child → parent, left to right', () => {
    const boxes = [box('orders'), box('customers'), box('items')]
    const pos = layoutDiagram(boxes, [
      { from: 'items', to: 'orders' },
      { from: 'orders', to: 'customers' },
    ])
    expect(pos.items.x).toBeLessThan(pos.orders.x)
    expect(pos.orders.x).toBeLessThan(pos.customers.x)
    expect(overlaps(pos, boxes)).toEqual([])
  })

  it('top to bottom when asked', () => {
    const boxes = [box('orders'), box('customers')]
    const pos = layoutDiagram(boxes, [{ from: 'orders', to: 'customers' }], { direction: 'TB' })
    expect(pos.orders.y).toBeLessThan(pos.customers.y)
  })

  it('packs tables without relationships into a wall shaped like the window, not one tall column', () => {
    const boxes = Array.from({ length: 12 }, (_, i) => box(`t${i}`, 120 + (i % 3) * 40))
    const pos = layoutDiagram(boxes, [], { aspect: 16 / 10 })
    expect(overlaps(pos, boxes)).toEqual([])
    const { w, h } = extent(pos, boxes)
    const ratio = w / h
    expect(ratio).toBeGreaterThan(0.9)
    expect(ratio).toBeLessThan(3)
  })

  it('keeps the loose tables clear of the related ones and the whole diagram compact', () => {
    // two related tables + four loose ones (the demo schema shape)
    const boxes = [box('enrollments', 160), box('students', 160), box('courses', 160), box('a', 160), box('b', 160), box('c', 160)]
    const pos = layoutDiagram(
      boxes,
      [
        { from: 'enrollments', to: 'students' },
        { from: 'enrollments', to: 'courses' },
      ],
      { aspect: 1.8 },
    )
    expect(overlaps(pos, boxes)).toEqual([])
    const { w, h } = extent(pos, boxes)
    // the old layout stacked a, b, c under one another (~4 tables tall); now it is wider than tall
    expect(w / h).toBeGreaterThan(1)
  })

  it('ignores relationships to tables that are not on the diagram and self references', () => {
    const boxes = [box('a'), box('b')]
    const pos = layoutDiagram(boxes, [
      { from: 'a', to: 'missing' },
      { from: 'b', to: 'b' },
    ])
    expect(Object.keys(pos).sort()).toEqual(['a', 'b'])
    expect(overlaps(pos, boxes)).toEqual([])
  })
})
