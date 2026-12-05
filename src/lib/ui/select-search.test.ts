import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { filterItems, installSearchableSelects, isEnhanceable, isSearchPopupOpen, selectItems } from './select-search'

function makeSelect(html: string, attrs = ''): HTMLSelectElement {
  const host = document.createElement('div')
  host.innerHTML = `<select ${attrs}>${html}</select>`
  document.body.appendChild(host)
  return host.querySelector('select')!
}

let dispose: () => void
beforeEach(() => {
  document.body.innerHTML = ''
  dispose = installSearchableSelects(document)
})
afterEach(() => dispose())

const search = () => document.querySelector<HTMLInputElement>('.ds-sel-search')
const rows = () => Array.from(document.querySelectorAll<HTMLElement>('.ds-sel-opt')).map((r) => r.textContent)

describe('searchable <select>', () => {
  it('flattens options and optgroups, filters on label or value', () => {
    const s = makeSelect('<option value="a">Alpha</option><optgroup label="More"><option value="b">Beta</option><option value="g">Gamma</option></optgroup>')
    const items = selectItems(s)
    expect(items.map((i) => `${i.kind}:${i.label}`)).toEqual(['option:Alpha', 'group:More', 'option:Beta', 'option:Gamma'])
    expect(filterItems(items, 'gam').map((i) => i.label)).toEqual(['More', 'Gamma'])
    expect(filterItems(items, 'a').length).toBe(4) // alpha + group + beta + gamma
    expect(filterItems(items, 'b').map((i) => i.label)).toEqual(['More', 'Beta']) // by value "b" too
    expect(filterItems(items, 'zzz')).toEqual([])
  })

  it('only single-choice, enabled selects are enhanced', () => {
    expect(isEnhanceable(makeSelect('<option>x</option>'))).toBe(true)
    expect(isEnhanceable(makeSelect('<option>x</option>', 'multiple'))).toBe(false)
    expect(isEnhanceable(makeSelect('<option>x</option>', 'size="4"'))).toBe(false)
    expect(isEnhanceable(makeSelect('<option>x</option>', 'disabled'))).toBe(false)
    expect(isEnhanceable(makeSelect('<option>x</option>', 'data-no-search'))).toBe(false)
  })

  it('click opens a search popup; typing filters; Enter picks and fires change', () => {
    const s = makeSelect('<option value="pg">PostgreSQL</option><option value="my">MySQL</option><option value="ms">SQL Server</option>')
    let changes = 0
    let inputs = 0
    s.addEventListener('change', () => changes++)
    s.addEventListener('input', () => inputs++)
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
    s.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true) // no OS list
    expect(isSearchPopupOpen()).toBe(true)
    expect(document.activeElement).toBe(search())
    expect(rows()).toEqual(['PostgreSQL', 'MySQL', 'SQL Server'])

    search()!.value = 'serv'
    search()!.dispatchEvent(new Event('input'))
    expect(rows()).toEqual(['SQL Server'])
    search()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(s.value).toBe('ms')
    expect(changes).toBe(1)
    expect(inputs).toBe(1)
    expect(isSearchPopupOpen()).toBe(false)
    expect(document.activeElement).toBe(s)
  })

  it('typing on a focused select opens the popup with that letter as the query', () => {
    const s = makeSelect('<option value="1">one</option><option value="2">two</option><option value="3">three</option>')
    s.focus()
    s.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true }))
    expect(search()!.value).toBe('t')
    expect(rows()).toEqual(['two', 'three'])
    // ↓ then Enter picks the second match
    search()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    search()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(s.value).toBe('3')
  })

  it('Escape closes without changing the value and does not reach outer handlers', () => {
    const s = makeSelect('<option value="a">A</option><option value="b">B</option>')
    let outer = 0
    window.addEventListener('keydown', () => outer++)
    s.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    search()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(isSearchPopupOpen()).toBe(false)
    expect(s.value).toBe('a')
    expect(outer).toBe(0) // the dialog around the select stays open
  })

  it('disabled options cannot be picked; arrows skip them', () => {
    const s = makeSelect('<option value="a">A</option><option value="b" disabled>B</option><option value="c">C</option>')
    s.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    search()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    search()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(s.value).toBe('c')
  })

  it('clicking outside closes; a multi-select is never touched', () => {
    const s = makeSelect('<option>a</option>')
    s.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    expect(isSearchPopupOpen()).toBe(false)
    const m = makeSelect('<option>a</option>', 'multiple')
    const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
    m.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(false)
    expect(isSearchPopupOpen()).toBe(false)
  })
})
