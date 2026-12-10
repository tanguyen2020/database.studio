import { expect, test } from '@playwright/test'
import { APP_URL, blockRemoteFonts, openDatabaseNode } from './helpers'

// Result panel columns can be resized by dragging the header edge (the request:
// "phải cho phép kéo co dãn giữa các cột"). Drives REAL pointer events — the grid
// uses pointerdown/move/up, not the HTML5 drag API (which WebView2 swallows).
test('result grid: drag a header edge to resize the column', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await blockRemoteFonts(page)
  await page.goto(APP_URL)
  await page.waitForSelector('#app > *', { timeout: 15_000 })
  await page.waitForTimeout(300)

  await page.getByRole('button', { name: /Postgres/ }).first().click()
  await page.waitForTimeout(200)
  await openDatabaseNode(page)
  await page.getByTitle('New SQL tab (Ctrl+T)').first().click()
  await page.waitForTimeout(200)
  await page.locator('.view-lines').first().click()
  await page.keyboard.type('SELECT * FROM students')
  await page.getByRole('button', { name: 'Run' }).first().click()
  await expect(page.getByText(/Rows 1–3 of 3/).first()).toBeVisible()

  const grid = page.locator('table.mono').first()
  const headers = grid.locator('thead th')
  const first = headers.nth(1) // 0 is the No. gutter
  const second = headers.nth(2)

  const w0 = (await first.boundingBox())!.width
  const nextW0 = (await second.boundingBox())!.width

  // drag the first column's grip 120px to the right
  const grip = first.locator('.col-grip')
  const box = (await grip.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 6 })
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 6 })
  await page.mouse.up()

  const w1 = (await first.boundingBox())!.width
  expect(w1).toBeGreaterThan(w0 + 100)
  // the neighbour keeps its width — the drag moves ONE column, it does not reflow
  expect(Math.abs((await second.boundingBox())!.width - nextW0)).toBeLessThan(2)

  // and it can be dragged back narrower
  const box2 = (await grip.boundingBox())!
  await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2)
  await page.mouse.down()
  await page.mouse.move(box2.x + box2.width / 2 - 90, box2.y + box2.height / 2, { steps: 8 })
  await page.mouse.up()
  const w2 = (await first.boundingBox())!.width
  expect(w2).toBeLessThan(w1 - 70)

  // double-clicking a grip resets every column back to content-sized
  await grip.dblclick()
  const w3 = (await first.boundingBox())!.width
  expect(Math.abs(w3 - w0)).toBeLessThan(2)

  expect(errors, `page errors: ${errors.join('\n')}`).toEqual([])
})

// Rows stay usable after a resize: cells keep their content, selection still
// works, and the widths reset when a new result arrives (they key to old columns).
test('result grid: resized columns keep working and reset on a new result', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await blockRemoteFonts(page)
  await page.goto(APP_URL)
  await page.waitForSelector('#app > *', { timeout: 15_000 })
  await page.waitForTimeout(300)

  await page.getByRole('button', { name: /Postgres/ }).first().click()
  await page.waitForTimeout(200)
  await openDatabaseNode(page)
  await page.getByTitle('New SQL tab (Ctrl+T)').first().click()
  await page.waitForTimeout(200)
  await page.locator('.view-lines').first().click()
  await page.keyboard.type('SELECT * FROM students')
  await page.getByRole('button', { name: 'Run' }).first().click()
  await expect(page.getByText(/Rows 1–3 of 3/).first()).toBeVisible()

  const grid = page.locator('table.mono').first()
  const first = grid.locator('thead th').nth(1)
  const w0 = (await first.boundingBox())!.width

  const grip = first.locator('.col-grip')
  const box = (await grip.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 130, box.y + box.height / 2, { steps: 8 })
  await page.mouse.up()
  expect((await first.boundingBox())!.width).toBeGreaterThan(w0 + 100)

  // data still renders and a cell can still be selected after the freeze
  const cell = grid.locator('tbody td').nth(1)
  await expect(cell).toBeVisible()
  await cell.click()
  await expect(page.getByText(/Rows 1–3 of 3/).first()).toBeVisible()

  // a fresh result drops the widths (its columns are different ones)
  await page.locator('.view-lines').first().click()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('SELECT * FROM students')
  await page.getByRole('button', { name: 'Run' }).first().click()
  await page.waitForTimeout(400)
  const wAfter = (await grid.locator('thead th').nth(1).boundingBox())!.width
  expect(Math.abs(wAfter - w0)).toBeLessThan(2)

  expect(errors, `page errors: ${errors.join('\n')}`).toEqual([])
})

// A result narrower than the panel: the spare room used to be spread over EVERY
// column in fixed layout — the # gutter (not resizable) grew to hundreds of px.
// Now a trailing filler column takes it, and dragging keeps the gutter small.
test('result grid: a narrow result does not blow up the # column', async ({ page }) => {
  await blockRemoteFonts(page)
  await page.goto(APP_URL)
  await page.waitForSelector('#app > *', { timeout: 15_000 })
  await page.getByRole('button', { name: /Postgres/ }).first().click()
  await openDatabaseNode(page)
  await page.getByTitle('New SQL tab (Ctrl+T)').first().click()
  await page.locator('.view-lines').first().click()
  await page.keyboard.type('SELECT id FROM profiles')
  await page.getByRole('button', { name: 'Run' }).first().click()
  const grid = page.locator('table.mono').first()
  await expect(grid.locator('td[data-cell]').first()).toBeVisible()

  const head = grid.locator('thead th')
  const gutterW = async () => (await head.nth(0).boundingBox())!.width
  const idW = async () => (await head.nth(1).boundingBox())!.width
  expect(await gutterW(), '# gutter stays sized to its digits').toBeLessThan(60)
  expect(await idW(), 'data column stays content-sized').toBeLessThan(200)
  // the table still spans the panel — the filler holds the rest
  const tableW = (await grid.boundingBox())!.width
  const panelW = (await page.locator('[role=grid]').first().boundingBox())!.width
  expect(tableW).toBeGreaterThan(panelW - 30)

  // drag the id column wider: only it grows, the gutter keeps its width
  const g0 = await gutterW()
  const w0 = await idW()
  const box = (await head.nth(1).locator('.col-grip').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2, { steps: 8 })
  await page.mouse.up()
  expect(await idW()).toBeGreaterThan(w0 + 80)
  expect(Math.abs((await gutterW()) - g0)).toBeLessThan(2)
})

test('result grid: the # column has its own grip', async ({ page }) => {
  await blockRemoteFonts(page)
  await page.goto(APP_URL)
  await page.waitForSelector('#app > *', { timeout: 15_000 })
  await page.getByRole('button', { name: /Postgres/ }).first().click()
  await openDatabaseNode(page)
  await page.getByTitle('New SQL tab (Ctrl+T)').first().click()
  await page.locator('.view-lines').first().click()
  await page.keyboard.type('SELECT id FROM profiles')
  await page.getByRole('button', { name: 'Run' }).first().click()
  const grid = page.locator('table.mono').first()
  await expect(grid.locator('td[data-cell]').first()).toBeVisible()

  const gutter = grid.locator('thead th').nth(0)
  const idTh = grid.locator('thead th').nth(1)
  const gw = async () => (await gutter.boundingBox())!.width
  const idw = async () => (await idTh.boundingBox())!.width
  const grip = gutter.getByRole('separator', { name: 'Resize column #' })
  await expect(grip).toHaveCount(1)
  const drag = async (dx: number) => {
    const b = (await grip.boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2, { steps: 8 })
    await page.mouse.up()
  }

  const g0 = await gw()
  const id0 = await idw()
  // wider: only # grows, the data column keeps its width
  await drag(80)
  expect(await gw()).toBeGreaterThan(g0 + 60)
  expect(Math.abs((await idw()) - id0)).toBeLessThan(2)
  // the row numbers move with it (the body gutter follows the header)
  const firstNum = grid.locator('tbody tr.grid-row').first().locator('td').first()
  expect(Math.abs((await firstNum.boundingBox())!.width - (await gw()))).toBeLessThan(2)

  // narrower than the numbers need: stops at the content width, never cuts them
  await drag(-400)
  expect(Math.abs((await gw()) - g0)).toBeLessThan(2)
  const cut = await firstNum.evaluate((td) => td.scrollWidth > td.clientWidth + 1)
  expect(cut, 'row number is not cut off').toBe(false)

  // double-click the grip: back to content-sized columns
  await drag(80)
  await grip.dblclick()
  expect(Math.abs((await gw()) - g0)).toBeLessThan(2)
})
