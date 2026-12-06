import { describe, expect, it } from 'vitest'
import { placePopup } from './popup-place'

describe('placePopup', () => {
  it('opens below when there is room', () => {
    const p = placePopup({ top: 100, bottom: 130, left: 20, width: 200 }, 800, 220)
    expect(p.top).toBe(134)
    expect(p.bottom).toBeUndefined()
    expect(p.maxHeight).toBe(220)
  })
  it('opens above a field near the bottom of the window', () => {
    const p = placePopup({ top: 640, bottom: 670, left: 20, width: 200 }, 700, 220)
    expect(p.top).toBeUndefined()
    expect(p.bottom).toBe(700 - 640 + 4)
    expect(p.maxHeight).toBe(220)
  })
  it('shrinks to the room it gets and keeps a minimum width', () => {
    const p = placePopup({ top: 60, bottom: 90, left: 0, width: 100 }, 200, 220, { minWidth: 160 })
    expect(p.width).toBe(160)
    expect(p.maxHeight).toBe(200 - 90 - 4 - 8)
  })
})
