import { expect, test } from '@playwright/test'
import { APP_URL, blockRemoteFonts } from './helpers'

// "Group by Folder" (right-click My Databases) groups connections by their folder.
// It must NOT throw away the per-engine grouping: inside each folder the
// connections still sit under their engine bands (PostgreSQL, MySQL, Redis…).
// Before this, folder mode listed the rows flat under each folder — and since the
// Group field is no longer in the form, every new connection lands in one
// "Ungrouped" folder, so the engine groups simply disappeared.

test('Group by Folder keeps the engine groups inside each folder', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await blockRemoteFonts(page)
  await page.goto(APP_URL)
  await page.waitForSelector('#app > *', { timeout: 15_000 })
  await page.waitForTimeout(400)

  const list = page.getByRole('tree', { name: 'Connections' })
  const bandsByType = (await list.locator('.grp-head .grp-label').allTextContents()).sort()
  const rowsByType = await list.locator('.conn-row').count()
  expect(bandsByType.length).toBeGreaterThan(3)

  // switch to Group by Folder
  await list.getByText('My Databases').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /Group by Folder/ }).click()

  // the folder level is there, and EVERY folder lists its rows under engine bands
  const folders = list.locator('[data-folder]')
  await expect.poll(() => folders.count()).toBeGreaterThan(1)
  for (const f of await folders.all()) {
    expect(await f.locator('.grp-head').count(), `engine bands in ${await f.getAttribute('data-folder')}`).toBeGreaterThan(0)
    // no row sits outside an engine band
    expect(await f.locator('.conn-row').count()).toBe(
      (await f.locator('.grp-head .grp-count').allTextContents()).reduce((n, c) => n + Number(c), 0),
    )
  }
  // the same connections and engines as Group by Type — nothing lost
  expect(await list.locator('.conn-row').count()).toBe(rowsByType)
  const bandsByFolder = [...new Set(await list.locator('[data-folder] .grp-head .grp-label').allTextContents())].sort()
  expect(bandsByFolder).toEqual([...new Set(bandsByType)].sort())

  // an engine band inside a folder collapses on its own
  const prod = list.locator('[data-folder="Production"]')
  const band = prod.locator('.grp-head').first()
  const bandRows = Number(await band.locator('.grp-count').textContent())
  const before = await prod.locator('.conn-row').count()
  await band.click()
  await expect(band).toHaveAttribute('aria-expanded', 'false')
  await expect.poll(() => prod.locator('.conn-row').count()).toBe(before - bandRows)

  // ← on a row collapses ITS band (keyboard nav still knows where a row lives)
  const analytics = list.locator('[data-folder="Analytics"]')
  await analytics.locator('.conn-row').first().click()
  await page.keyboard.press('ArrowLeft')
  await expect(analytics.locator('.grp-head').first()).toHaveAttribute('aria-expanded', 'false')

  // collapsing a folder hides its bands; switching back restores Group by Type
  await list.getByRole('button', { name: /^Analytics \d+$/ }).click()
  await expect(analytics).toHaveCount(0)
  await list.getByText('My Databases').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /Group by Type/ }).click()
  await expect(folders).toHaveCount(0)
  expect((await list.locator('.grp-head .grp-label').allTextContents()).sort()).toEqual(bandsByType)

  expect(errors, `page errors: ${errors.join('\n')}`).toEqual([])
})
