import { expect, test, type Page } from '@playwright/test'
import { APP_URL, blockRemoteFonts, openDatabaseNode } from './helpers'

// The ER diagram (SvelteFlow) must not show through, or catch clicks on, the tab in
// front of it: background tabs stay mounted (keep-alive), hidden — but the diagram's
// own elements set `visibility`/`pointer-events` back on, which used to paint the
// diagram over a newly opened Query tab.
async function openEr(page: Page, item: string) {
  await page.getByText('public', { exact: true }).first().click({ button: 'right' })
  await page.getByText(item, { exact: true }).first().click()
  await expect(page.locator('.svelte-flow').first()).toBeVisible()
}

test('a Query tab opened after an ER diagram is not covered by it', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await blockRemoteFonts(page)
  await page.goto(APP_URL)
  await page.waitForSelector('#app > *', { timeout: 15_000 })
  await page.getByRole('button', { name: /Postgres/ }).first().click()
  await page.waitForTimeout(500)
  await openDatabaseNode(page)
  await openEr(page, 'View ER Diagram')
  await openEr(page, 'New ER Diagram')

  await page.getByTitle('New SQL tab (Ctrl+T)').first().click()
  const editor = page.locator('[data-tab-pane][data-active="true"] .view-lines')
  await expect(editor).toBeVisible()
  // nothing of the diagrams is painted or hit-testable over the Query tab
  const onTop = await page.evaluate(() => {
    const pane = document.querySelector('[data-tab-pane][data-active="true"]')!.getBoundingClientRect()
    const pts: string[] = []
    for (const fx of [0.25, 0.5, 0.75]) for (const fy of [0.3, 0.6, 0.9]) {
      const el = document.elementFromPoint(pane.left + pane.width * fx, pane.top + pane.height * fy)
      if (el?.closest('[data-tab-pane][data-active="false"]')) pts.push(el.className.toString())
    }
    return pts
  })
  expect(onTop, 'background ER elements on top of the Query tab').toEqual([])
  const visibleEr = await page.evaluate(() =>
    [...document.querySelectorAll('[data-tab-pane][data-active="false"] .svelte-flow *')].filter((e) => getComputedStyle(e).visibility === 'visible').length,
  )
  expect(visibleEr, 'visible ER elements in a hidden tab').toBe(0)
  await editor.click()
  await page.keyboard.type('select 1')
  await expect(editor).toContainText('select 1')
  expect(errors, errors.join('\n')).toEqual([])
})

// A diagram built by dragging tables in: each table can be taken off again — the ×
// on its header, Delete on a selected table, or the right-click menu. The database
// is not touched (no statement runs).
test('tables dragged into a New ER Diagram can be removed again', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await blockRemoteFonts(page)
  await page.goto(APP_URL)
  await page.waitForSelector('#app > *', { timeout: 15_000 })
  await page.getByRole('button', { name: /Postgres/ }).first().click()
  await page.waitForTimeout(500)
  await openDatabaseNode(page)
  await openEr(page, 'New ER Diagram')
  const canvas = page.locator('[data-tab-pane][data-active="true"] .er-canvas')
  const drop = async (table: string, x: number, y: number) => {
    const box = (await canvas.boundingBox())!
    await canvas.evaluate(
      (el, { table, cx, cy }) => {
        const dt = new DataTransfer()
        dt.setData('application/x-ds-er-table', JSON.stringify({ schema: 'public', table }))
        el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: cx, clientY: cy }))
        el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: cx, clientY: cy }))
      },
      { table, cx: box.x + x, cy: box.y + y },
    )
  }
  const node = (t: string) => canvas.locator(`.svelte-flow__node[data-id="${t}"]`)
  await drop('students', 120, 120)
  await drop('courses', 420, 120)
  await drop('enrollments', 120, 360)
  await expect(canvas.locator('.svelte-flow__node')).toHaveCount(3)
  const statements = await page.evaluate(() => (window as unknown as { __ipcCalls?: Record<string, number> }).__ipcCalls?.exec_statement ?? 0)

  // 1. the × on the header (shown on hover)
  await node('courses').hover()
  await page.getByRole('button', { name: 'Remove courses from diagram' }).click()
  await expect(node('courses')).toHaveCount(0)

  // 2. Delete on a selected table
  await node('enrollments').locator('.mono').first().click()
  await page.keyboard.press('Delete')
  await expect(node('enrollments')).toHaveCount(0)

  // 3. right-click → Remove
  await node('students').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /Remove “students” from diagram/ }).click()
  await expect(canvas.locator('.svelte-flow__node')).toHaveCount(0)
  await expect(canvas.getByText('Drag tables from the Explorer here to build the diagram')).toBeVisible()

  // the database was not touched
  expect(await page.evaluate(() => (window as unknown as { __ipcCalls?: Record<string, number> }).__ipcCalls?.exec_statement ?? 0)).toBe(statements)
  expect(errors, errors.join('\n')).toEqual([])
})
