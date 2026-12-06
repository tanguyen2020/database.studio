<script lang="ts">
  import Icon from '$lib/components/Icon.svelte'
  import { placePopup, revealInList, type PopupPlace } from '$lib/ui/popup-place'
  // Searchable single-select dropdown (combobox over a FIXED option list — pick one,
  // no free text). Used where a native <select> would be tedious to scan (many
  // connections / databases). Menu is position:fixed so it escapes container clipping.
  interface Option {
    value: string | null
    label: string
  }
  interface Props {
    value: string | null
    options: Option[]
    placeholder?: string
    title?: string
    disabled?: boolean
    /** legible mode: sans-serif UI font, larger + medium weight (for name pickers
     *  like database/schema where monospace reads poorly). Default keeps `.mono`. */
    legible?: boolean
    /** called when the user picks an option (for one-way / optional-field usage) */
    onChange?: (v: string | null) => void
    /** stretch to the container width instead of the default min-width (for form
     *  fields whose value can be long, e.g. a collation name). */
    wide?: boolean
    /** cap how many options are RENDERED at once (undefined = all, the default).
     *  Only needed for very long server lists — SQL Server ships ~5,500 collations
     *  and painting them all would stall the menu; the rest surface as you type. */
    limit?: number
    /** accessible name of the field (falls back to `title`). */
    ariaLabel?: string
  }
  let { value = $bindable(), options, placeholder = 'Select…', title = '', disabled = false, legible = false, onChange, limit, wide = false, ariaLabel }: Props = $props()

  const textFont = $derived(legible ? 'font-size:var(--px-13);font-weight:500' : 'font-size:var(--px-12)')

  let open = $state(false)
  let query = $state('')
  let active = $state(0)
  let inputEl: HTMLInputElement
  let searchEl = $state<HTMLInputElement>()
  const listId = `ss-list-${Math.random().toString(36).slice(2, 9)}`
  let menuEl = $state<HTMLDivElement>()
  let menu = $state<PopupPlace>({ top: 0, left: 0, width: 0, maxHeight: 340 })

  const selectedLabel = $derived(options.find((o) => o.value === value)?.label ?? '')
  // as wide as the value it shows (the min-width keeps short ones a usable size) —
  // without it the field took the browser default of ~20 characters for "app"
  const fieldSize = $derived(Math.max(6, Math.min(32, (selectedLabel || placeholder).length + 2)))
  const matching = $derived(
    query.trim() === '' ? options : options.filter((o) => o.label.toLowerCase().includes(query.trim().toLowerCase())),
  )
  const filtered = $derived(limit != null && matching.length > limit ? matching.slice(0, limit) : matching)
  const hiddenCount = $derived(matching.length - filtered.length)

  function anchor() {
    menu = placePopup(inputEl.getBoundingClientRect(), window.innerHeight, 340, { minWidth: 220 })
  }
  function openMenu(start = '') {
    if (disabled) return
    if (!open) {
      anchor()
      active = Math.max(0, options.findIndex((o) => o.value === value))
      open = true
    }
    query = start
    if (start) active = 0
    // the search box lives in the popup: typing goes there, the field keeps the choice
    queueMicrotask(() => searchEl?.focus())
  }
  function close(refocus: boolean) {
    open = false
    query = ''
    if (refocus) inputEl?.focus({ preventScroll: true })
  }
  // keep `active` within the filtered list, and the highlight scrolled into view
  $effect(() => {
    if (active > filtered.length - 1) active = Math.max(0, filtered.length - 1)
  })
  $effect(() => {
    if (open && menuEl) revealInList(menuEl, menuEl.querySelectorAll('[role="option"]')[active] as HTMLElement | undefined)
  })
  function choose(o: Option) {
    value = o.value
    onChange?.(o.value)
    close(true)
  }
  // keys on the closed field: open it (typing a letter starts the search with it)
  function onFieldKey(e: KeyboardEvent) {
    if (open) return onKey(e)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ' || e.key === 'F4') {
      openMenu()
      e.preventDefault()
    }
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      if (!open) openMenu()
      else active = Math.min(active + 1, filtered.length - 1)
      e.preventDefault()
    } else if (e.key === 'ArrowUp') {
      if (!open) openMenu()
      else active = Math.max(active - 1, 0)
      e.preventDefault()
    } else if (e.key === 'Enter' && open) {
      const pick = filtered[active] ?? filtered[0]
      if (pick != null) {
        choose(pick)
        e.preventDefault()
      }
    } else if (e.key === 'Escape' && open) {
      close(true)
      e.preventDefault()
      e.stopPropagation()
    } else if (e.key === 'Tab' && open) {
      close(false)
    }
  }

  $effect(() => {
    if (!open) return
    const down = (ev: MouseEvent) => {
      const t = ev.target as Node
      if (inputEl && !inputEl.contains(t) && !(t as HTMLElement)?.closest?.('[data-searchselect-menu]')) open = false
    }
    // the page / dialog scrolled: follow the field; close only once it is off screen
    const onScroll = (ev: Event) => {
      if (menuEl && menuEl.contains(ev.target as Node)) return
      if ((ev.target as HTMLElement)?.closest?.('[data-searchselect-menu]')) return
      const r = inputEl?.getBoundingClientRect()
      if (!r || r.bottom < 0 || r.top > window.innerHeight) open = false
      else anchor()
    }
    const close = () => anchor()
    window.addEventListener('mousedown', down)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', close)
    }
  })
</script>

<!-- The field always shows the current choice. Opening it shows the same popup as
     every other dropdown (ui/select-search.ts): a search box on top, the chosen row
     tinted with a check, and "No match" instead of an empty list. -->
<span class="ss" class:open style="position:relative;display:inline-flex;align-items:center;{wide ? 'width:100%' : ''}">
  <input
    bind:this={inputEl}
    class={legible ? '' : 'mono'}
    {title}
    aria-label={ariaLabel || undefined}
    aria-expanded={open}
    aria-haspopup="listbox"
    {disabled}
    value={selectedLabel}
    size={wide ? undefined : fieldSize}
    placeholder={selectedLabel || placeholder}
    oninput={(e) => { const typed = e.currentTarget.value; e.currentTarget.value = selectedLabel; openMenu(typed) }}
    onclick={() => (open ? close(false) : openMenu())}
    onkeydown={onFieldKey}
    spellcheck="false"
    autocomplete="off"
    style="background:var(--panel);border:var(--px-1) solid var(--border);border-radius:var(--px-7);padding:var(--px-5) var(--px-22) var(--px-5) var(--px-10);{textFont};color:var(--text);outline:none;cursor:pointer;caret-color:transparent;{wide ? 'width:100%' : 'min-width:var(--px-150)'}"
  />
  <span class="ss-chev" aria-hidden="true"><Icon name="chevron-down" size={11} /></span>
  {#if open}
    <div
      class="ds-sel-pop"
      data-searchselect-menu
      style="{menu.top != null ? `top:${menu.top}px` : `bottom:${menu.bottom}px`};left:{menu.left}px;min-width:{menu.width}px;max-height:{menu.maxHeight}px"
    >
      <input
        bind:this={searchEl}
        bind:value={query}
        class="ds-sel-search"
        type="text"
        placeholder="Search…"
        spellcheck="false"
        autocomplete="off"
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-label={`Search ${ariaLabel || title || 'options'}`}
        oninput={() => (active = 0)}
        onkeydown={onKey}
      />
      <div bind:this={menuEl} id={listId} class="ds-sel-list" role="listbox" tabindex="-1" aria-label={`${ariaLabel || title || ""} options`.trim()}>
        {#each filtered as o, i (o.value ?? o.label)}
          <div
            class="ds-sel-opt"
            class:active={i === active}
            role="option"
            aria-selected={o.value === value}
            tabindex="-1"
            onmousedown={(e) => { e.preventDefault(); choose(o) }}
            onmouseenter={() => (active = i)}
          ><span class="ds-sel-label {legible ? '' : 'mono'}">{o.label}</span></div>
        {/each}
        {#if hiddenCount > 0}
          <div class="ds-sel-empty">…{hiddenCount} more — keep typing</div>
        {:else if filtered.length === 0}
          <div class="ds-sel-empty">No match for “{query.trim()}”</div>
        {/if}
      </div>
    </div>
  {/if}
</span>

<style>
  .ss-chev {
    position: absolute;
    right: var(--px-7);
    display: inline-flex;
    color: var(--muted);
    pointer-events: none;
    transition: transform 0.12s;
  }
  .ss.open .ss-chev {
    transform: rotate(180deg);
    color: var(--primary);
  }
  .ss.open > input {
    border-color: var(--primary) !important;
    box-shadow: 0 0 0 var(--px-3) var(--ring-soft);
  }
  .ss > input::placeholder {
    color: var(--muted);
  }
</style>
