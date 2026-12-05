import { expect, test } from '@playwright/test'
import { APP_URL, blockRemoteFonts, openDatabaseNode } from './helpers'

// The Query Editor's "Switch connection" menu listed every connection with no
// height limit — with many connections it ran off the bottom of the window.
// It now fits the room under its button, scrolls its list, and is searchable.
test('switch connection menu fits the window, scrolls and searches', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 560 })
  await blockRemoteFonts(page)
  await page.goto(APP_URL)
  await page.waitForSelector('#app > *', { timeout: 15_000 })
  await page.getByRole('button', { name: /Postgres/ }).first().click()
  await openDatabaseNode(page)
  await page.getByTitle('New SQL tab (Ctrl+T)').first().click()

  const pane = page.locator('[data-tab-pane][data-active="true"]')
  const trigger = pane.getByTitle('Switch connection')
  await trigger.click()
  const menu = pane.locator('[data-conn-switch]')
  await expect(menu).toBeVisible()
  const search = menu.getByLabel('Search connections')
  await expect(search).toBeFocused()

  const fit = await menu.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const list = el.querySelector('.wk-conn-list') as HTMLElement
    return { bottom: r.bottom, vh: window.innerHeight, scrolls: list.scrollHeight > list.clientHeight }
  })
  expect(fit.bottom, 'menu stays inside the window').toBeLessThanOrEqual(fit.vh)
  expect(fit.scrolls, 'the list scrolls instead of growing').toBe(true)
  const total = await menu.getByRole('option').count()
  expect(total).toBeGreaterThan(8)

  // the last connection is reachable by scrolling the list
  const last = menu.getByRole('option').last()
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport()

  await search.fill('mysql')
  const opts = menu.getByRole('option')
  expect(await opts.count()).toBeLessThan(total)
  await expect(opts.first()).toContainText(/MySQL/i)
  await page.screenshot({ path: 'test-results/connection-switch.png' })

  // Escape closes only the menu
  await search.press('Escape')
  await expect(menu).toHaveCount(0)

  // keyboard pick
  await trigger.click()
  await menu.getByLabel('Search connections').fill('mysql')
  await page.keyboard.press('Enter')
  await expect(menu).toHaveCount(0)
  await expect(trigger).toContainText(/MySQL/)

  // nothing matches → says so
  await trigger.click()
  await menu.getByLabel('Search connections').fill('zzz-none')
  await expect(menu.getByText(/No connection matches/)).toBeVisible()
})
