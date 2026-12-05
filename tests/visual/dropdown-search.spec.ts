import { expect, test } from '@playwright/test'
import { APP_URL, blockRemoteFonts, openDatabaseNode } from './helpers'

// Rule: every dropdown is searchable. Native <select>s open the app's own popup
// (ui/select-search.ts) with a search box instead of the OS list; the select
// stays the source of truth, so bindings and handlers see a normal change.

test('dropdown in a dialog: search, Escape keeps the dialog, Enter picks', async ({ page }) => {
  await blockRemoteFonts(page)
  await page.goto(APP_URL)
  await page.waitForSelector('#app > *', { timeout: 15_000 })
  await page.getByTitle('New connection').first().click()
  await page.locator('.picker-card[title="PostgreSQL"]').click()
  const dialog = page.getByRole('dialog', { name: 'New connection' })
  await expect(dialog).toBeVisible()

  const env = dialog.locator('select.cm-input').first()
  await env.click()
  const pop = page.locator('.ds-sel-pop')
  await expect(pop).toBeVisible()
  const search = pop.locator('.ds-sel-search')
  await expect(search).toBeFocused()
  await expect(pop.getByRole('option')).toHaveCount(await env.locator('option').count())
  await page.screenshot({ path: 'test-results/dropdown-search-open.png' })

  await search.fill('stag')
  await expect(pop.getByRole('option')).toHaveText(['Staging'])

  // Escape closes only the popup — not the dialog it sits in
  await search.press('Escape')
  await expect(pop).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await expect(env).toBeFocused()

  // typing on the focused select opens the popup with that letter as the query
  await env.press('l')
  await expect(pop).toBeVisible()
  await expect(search).toHaveValue('l')
  await page.keyboard.type('oc')
  await expect(pop.getByRole('option')).toHaveText(['Local'])
  await page.keyboard.press('Enter')
  await expect(pop).toHaveCount(0)
  await expect(env).toHaveValue('local')

  // a click picks too; the selected row is marked when it reopens
  await env.click()
  await pop.getByRole('option', { name: 'Production' }).click()
  await expect(env).toHaveValue('production')
  await env.click()
  await expect(pop.getByRole('option', { name: 'Production' })).toHaveAttribute('aria-selected', 'true')
  // the look: field framed in the accent colour while open, the chosen row tinted
  // in the accent colour with a check mark on its right
  const look = await page.evaluate(() => {
    const sel = document.querySelector('[role=dialog] select.cm-input') as HTMLSelectElement
    const row = document.querySelector('.ds-sel-opt[aria-selected=true]') as HTMLElement
    const probe = document.createElement('span')
    probe.style.color = 'var(--primary)'
    document.body.appendChild(probe)
    const primary = getComputedStyle(probe).color
    probe.remove()
    const after = getComputedStyle(row, '::after')
    return { expanded: sel.getAttribute('aria-expanded'), border: getComputedStyle(sel).borderTopColor, rowColor: getComputedStyle(row).color, rowBg: getComputedStyle(row).backgroundColor, check: after.width, checkBg: after.backgroundColor, primary }
  })
  expect(look.expanded).toBe('true')
  expect(look.border).toBe(look.primary)
  expect(look.rowColor).toBe(look.primary)
  expect(look.rowBg).not.toBe('rgba(0, 0, 0, 0)')
  expect(look.check).toBe('14px')
  expect(look.checkBg).toBe(look.primary)
  await page.screenshot({ path: 'test-results/dropdown-search-selected.png' })
  await page.evaluate(() => document.documentElement.classList.remove('dark'))
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'test-results/dropdown-search-selected-light.png' })
  await page.evaluate(() => document.documentElement.classList.add('dark'))
  await page.waitForTimeout(400)
  // clicking outside closes it, value unchanged
  await dialog.getByText('New connection', { exact: true }).click()
  await expect(pop).toHaveCount(0)
  await expect(env).toHaveValue('production')
})

test('dropdown with numeric values (result Page size) drives the grid', async ({ page }) => {
  await blockRemoteFonts(page)
  await page.goto(APP_URL)
  await page.waitForSelector('#app > *', { timeout: 15_000 })
  await page.getByRole('button', { name: /Postgres/ }).first().click()
  await openDatabaseNode(page)
  await page.getByTitle('New SQL tab (Ctrl+T)').first().click()
  await page.locator('.view-lines').first().click()
  await page.keyboard.type('SELECT * FROM perf_rows_1000')
  await page.getByRole('button', { name: 'Run' }).first().click()
  const pane = page.locator('[data-tab-pane][data-active="true"]')
  await expect(pane.getByText(/Rows 1–100 of 1,000/)).toBeVisible()

  await pane.getByLabel('Page size').click()
  const pop = page.locator('.ds-sel-pop')
  await pop.locator('.ds-sel-search').fill('500')
  await expect(pop.getByRole('option')).toHaveText(['500'])
  await page.keyboard.press('Enter')
  await expect(pane.getByText(/Rows 1–500 of 1,000/)).toBeVisible()
  await expect(pane.getByLabel('Page size')).toHaveValue('500')
  await page.screenshot({ path: 'test-results/dropdown-search.png' })
})
