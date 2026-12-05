/**
 * Every dropdown in the app is searchable (rule). Instead of rewriting ~120
 * native `<select>`s one by one, this enhances ALL of them — present and future —
 * in place: opening a single-choice `<select>` (click, Enter/Space/F4/Alt+↓, or just
 * starting to type) shows our own popup with a search box instead of the OS list.
 *
 * The native `<select>` stays the single source of truth: picking an option sets
 * `select.value` and fires `input` + `change`, exactly like the OS list would, so
 * `bind:value`, `onchange` handlers and Playwright's `selectOption` keep working.
 * ↑/↓ on a closed select still step through options natively.
 *
 * Opt-out (rare): `<select data-no-search>`. Multi-selects and list boxes
 * (`multiple`, `size > 1`) are left alone.
 */

const RENDER_CAP = 500

export interface SelectItem {
  kind: 'option' | 'group'
  label: string
  value: string
  disabled: boolean
  /** index in select.options (options only) */
  index: number
}

/** Flatten a select into rows (optgroup headers + options) in document order. */
export function selectItems(sel: HTMLSelectElement): SelectItem[] {
  const out: SelectItem[] = []
  let index = 0
  for (const child of Array.from(sel.children)) {
    if (child instanceof HTMLOptGroupElement) {
      out.push({ kind: 'group', label: child.label, value: '', disabled: child.disabled, index: -1 })
      for (const o of Array.from(child.children)) {
        if (o instanceof HTMLOptionElement) {
          out.push({ kind: 'option', label: optionText(o), value: o.value, disabled: o.disabled || child.disabled, index: index++ })
        }
      }
    } else if (child instanceof HTMLOptionElement) {
      out.push({ kind: 'option', label: optionText(child), value: child.value, disabled: child.disabled, index: index++ })
    }
  }
  return out
}

function optionText(o: HTMLOptionElement): string {
  return (o.label || o.textContent || '').replace(/\s+/g, ' ').trim()
}

/** Rows matching `query` (case-insensitive, on the label or the value); a group
 *  header stays only if one of its options matches. */
export function filterItems(items: SelectItem[], query: string): SelectItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return items
  const out: SelectItem[] = []
  let header: SelectItem | null = null
  for (const it of items) {
    if (it.kind === 'group') {
      header = it
      continue
    }
    if (it.label.toLowerCase().includes(q) || it.value.toLowerCase().includes(q)) {
      if (header) {
        out.push(header)
        header = null
      }
      out.push(it)
    }
  }
  return out
}

/** Whether this element should get the searchable popup. */
export function isEnhanceable(el: Element | null): el is HTMLSelectElement {
  return (
    el instanceof HTMLSelectElement &&
    !el.multiple &&
    el.size <= 1 &&
    !el.disabled &&
    !el.hasAttribute('data-no-search')
  )
}

interface OpenState {
  select: HTMLSelectElement
  pop: HTMLDivElement
  input: HTMLInputElement
  list: HTMLDivElement
  items: SelectItem[]
  shown: SelectItem[]
  active: number
  cleanup: () => void
}

let current: OpenState | null = null

export function isSearchPopupOpen(): boolean {
  return current !== null
}

function pickable(st: OpenState): number[] {
  const out: number[] = []
  st.shown.forEach((it, i) => {
    if (it.kind === 'option' && !it.disabled) out.push(i)
  })
  return out
}

function render(st: OpenState) {
  const q = st.input.value
  st.shown = filterItems(st.items, q)
  const capped = st.shown.length > RENDER_CAP ? st.shown.slice(0, RENDER_CAP) : st.shown
  st.list.replaceChildren()
  capped.forEach((it, i) => {
    const row = document.createElement('div')
    if (it.kind === 'group') {
      row.className = 'ds-sel-group'
      row.setAttribute('role', 'presentation')
      row.textContent = it.label
    } else {
      row.className = 'ds-sel-opt'
      row.setAttribute('role', 'option')
      row.id = `ds-sel-opt-${i}`
      const label = document.createElement('span')
      label.className = 'ds-sel-label'
      label.textContent = it.label || ' '
      row.appendChild(label)
      row.title = it.label
      const selected = it.index === st.select.selectedIndex
      row.setAttribute('aria-selected', String(selected))
      if (it.disabled) row.setAttribute('aria-disabled', 'true')
      if (i === st.active) row.classList.add('active')
      row.addEventListener('mousedown', (e) => {
        e.preventDefault()
        if (!it.disabled) choose(st, it)
      })
      row.addEventListener('mousemove', () => {
        if (st.active !== i && !it.disabled) setActive(st, i)
      })
    }
    st.list.appendChild(row)
  })
  if (st.shown.length > capped.length) {
    const more = document.createElement('div')
    more.className = 'ds-sel-empty'
    more.textContent = `…${st.shown.length - capped.length} more — keep typing`
    st.list.appendChild(more)
  }
  if (st.shown.length === 0) {
    const none = document.createElement('div')
    none.className = 'ds-sel-empty'
    none.textContent = q.trim() ? `No match for “${q.trim()}”` : 'No options'
    st.list.appendChild(none)
  }
  syncActive(st)
}

function syncActive(st: OpenState) {
  st.list.querySelectorAll('.ds-sel-opt.active').forEach((n) => n.classList.remove('active'))
  const row = st.list.querySelector<HTMLElement>(`#ds-sel-opt-${st.active}`)
  if (row) {
    row.classList.add('active')
    st.input.setAttribute('aria-activedescendant', row.id)
    row.scrollIntoView?.({ block: 'nearest' })
  } else {
    st.input.removeAttribute('aria-activedescendant')
  }
}

function setActive(st: OpenState, i: number) {
  st.active = i
  syncActive(st)
}

function place(st: OpenState) {
  const r = st.select.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = Math.min(Math.max(r.width, 220), vw - 16)
  const left = Math.max(8, Math.min(r.left, vw - width - 8))
  st.pop.style.width = `${width}px`
  st.pop.style.left = `${left}px`
  const below = vh - r.bottom - 8
  const above = r.top - 8
  const want = Math.min(360, st.pop.scrollHeight || 360)
  if (below >= Math.min(want, 200) || below >= above) {
    st.pop.style.top = `${r.bottom + 4}px`
    st.pop.style.bottom = ''
    st.pop.style.maxHeight = `${Math.max(120, below)}px`
  } else {
    st.pop.style.top = ''
    st.pop.style.bottom = `${vh - r.top + 4}px`
    st.pop.style.maxHeight = `${Math.max(120, above)}px`
  }
}

function choose(st: OpenState, it: SelectItem) {
  const sel = st.select
  close(true)
  if (sel.selectedIndex !== it.index) {
    sel.selectedIndex = it.index
    sel.dispatchEvent(new Event('input', { bubbles: true }))
    sel.dispatchEvent(new Event('change', { bubbles: true }))
  }
}

export function closeSearchPopup(refocus = false) {
  close(refocus)
}

function close(refocus: boolean) {
  const st = current
  if (!st) return
  current = null
  st.cleanup()
  st.pop.remove()
  st.select.removeAttribute('aria-expanded')
  if (refocus && st.select.isConnected) st.select.focus({ preventScroll: true })
}

/** Open the searchable popup for `select` (optionally starting with `query`). */
export function openSearchPopup(select: HTMLSelectElement, query = '') {
  close(false)
  const pop = document.createElement('div')
  pop.className = 'ds-sel-pop'
  pop.setAttribute('data-select-search', '')
  const input = document.createElement('input')
  input.className = 'ds-sel-search'
  input.type = 'text'
  input.placeholder = 'Search…'
  input.spellcheck = false
  input.autocomplete = 'off'
  input.setAttribute('role', 'combobox')
  input.setAttribute('aria-expanded', 'true')
  const name = select.getAttribute('aria-label') || select.title || ''
  input.setAttribute('aria-label', name ? `Search ${name}` : 'Search options')
  input.value = query
  const list = document.createElement('div')
  list.className = 'ds-sel-list'
  list.setAttribute('role', 'listbox')
  if (name) list.setAttribute('aria-label', name)
  pop.append(input, list)
  document.body.appendChild(pop)

  const st: OpenState = {
    select,
    pop,
    input,
    list,
    items: selectItems(select),
    shown: [],
    active: -1,
    cleanup: () => {},
  }
  current = st
  select.setAttribute('aria-expanded', 'true')

  render(st)
  // start on the current value (or the first pickable row when filtering)
  const sel = st.shown.findIndex((it) => it.kind === 'option' && it.index === select.selectedIndex)
  st.active = query || sel < 0 ? (pickable(st)[0] ?? -1) : sel
  syncActive(st)
  place(st)

  const onInput = () => {
    render(st)
    st.active = pickable(st)[0] ?? -1
    syncActive(st)
  }
  const onKey = (e: KeyboardEvent) => {
    const rows = pickable(st)
    const pos = rows.indexOf(st.active)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (rows.length) setActive(st, rows[Math.min(pos + 1, rows.length - 1)] ?? rows[0])
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (rows.length) setActive(st, rows[Math.max(pos - 1, 0)] ?? rows[0])
    } else if (e.key === 'PageDown' || e.key === 'PageUp') {
      e.preventDefault()
      if (rows.length) {
        const step = e.key === 'PageDown' ? 10 : -10
        setActive(st, rows[Math.max(0, Math.min(rows.length - 1, Math.max(pos, 0) + step))])
      }
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const it = st.shown[st.active] ?? st.shown[rows[0]]
      if (it && it.kind === 'option' && !it.disabled) choose(st, it)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      close(true)
    } else if (e.key === 'Tab') {
      close(false)
      return
    }
    // keep the popup's keys away from window/document shortcut handlers and the
    // dialog the select lives in (Escape there would close the whole dialog)
    e.stopPropagation()
  }
  const onDown = (e: MouseEvent) => {
    const t = e.target as Node
    if (pop.contains(t)) return
    if (t === select) return // the select's own mousedown toggles (see installer)
    close(false)
  }
  // the page moving under an open popup (a dialog laying out, a scrolled panel,
  // a resized window) re-anchors it; it only closes once the select is gone/off-screen
  const follow = () => {
    if (current !== st) return
    const r = select.getBoundingClientRect()
    const gone = !select.isConnected || r.width === 0 || r.bottom < 0 || r.top > window.innerHeight
    if (gone) close(false)
    else place(st)
  }
  const onScroll = (e: Event) => {
    if (pop.contains(e.target as Node)) return
    follow()
  }
  const onResize = follow
  input.addEventListener('input', onInput)
  input.addEventListener('keydown', onKey)
  document.addEventListener('mousedown', onDown, true)
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', onResize)
  st.cleanup = () => {
    input.removeEventListener('input', onInput)
    input.removeEventListener('keydown', onKey)
    document.removeEventListener('mousedown', onDown, true)
    window.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('resize', onResize)
  }
  input.focus({ preventScroll: true })
  input.setSelectionRange(input.value.length, input.value.length)
}

/** Install once (main.ts). Returns a disposer. */
export function installSearchableSelects(doc: Document = document): () => void {
  const onDown = (e: MouseEvent) => {
    if (e.button !== 0) return
    const sel = (e.target as Element | null)?.closest?.('select') ?? null
    if (!isEnhanceable(sel)) return
    e.preventDefault() // no OS list
    if (current?.select === sel) {
      close(true)
      return
    }
    sel.focus({ preventScroll: true })
    openSearchPopup(sel)
  }
  const onKey = (e: KeyboardEvent) => {
    const sel = e.target as Element | null
    if (!isEnhanceable(sel) || e.defaultPrevented) return
    const k = e.key
    const opener = k === 'Enter' || k === ' ' || k === 'F4' || (e.altKey && (k === 'ArrowDown' || k === 'ArrowUp'))
    const typed = k.length === 1 && k !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey
    if (!opener && !typed) return
    e.preventDefault()
    e.stopPropagation()
    openSearchPopup(sel, typed ? k : '')
  }
  doc.addEventListener('mousedown', onDown, true)
  doc.addEventListener('keydown', onKey, true)
  return () => {
    doc.removeEventListener('mousedown', onDown, true)
    doc.removeEventListener('keydown', onKey, true)
    close(false)
  }
}
