import { expect, test } from '@playwright/test'
import { APP_URL, blockRemoteFonts, openDatabaseNode } from './helpers'

// Headless Chromium hides scrollbars by default; this test is about them.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } })

// The result grid scrolls more than any other surface; its scrollbar used the
// global thin pill (~4px visible) and was hard to see/grab. It now has its own
// wider bar with a visible track — measured here, not assumed.
test('result grid: scrollbar is wide and visible', async ({ page }) => {
  await blockRemoteFonts(page)
  await page.goto(APP_URL)
  await page.waitForSelector('#app > *', { timeout: 15_000 })
  await page.getByRole('button', { name: /Postgres/ }).first().click()
  await openDatabaseNode(page)
  await page.getByTitle('New SQL tab (Ctrl+T)').first().click()
  await page.locator('.view-lines').first().click()
  await page.keyboard.type('SELECT * FROM perf_rows_1000')
  await page.getByRole('button', { name: 'Run' }).first().click()

  const grid = page.locator('[data-tab-pane][data-active="true"] .rg-scroll')
  await expect(grid).toBeVisible()
  await expect.poll(() => grid.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)

  const m = await grid.evaluate((el) => {
    const thumb = getComputedStyle(el, '::-webkit-scrollbar-thumb')
    const track = getComputedStyle(el, '::-webkit-scrollbar-track')
    return {
      // a classic (non-overlay) scrollbar takes layout space: its width is exact
      bar: el.offsetWidth - el.clientWidth - parseFloat(getComputedStyle(el).borderLeftWidth) - parseFloat(getComputedStyle(el).borderRightWidth),
      thumb: thumb.backgroundColor,
      track: track.backgroundColor,
    }
  })
  expect(m.bar, 'vertical scrollbar width').toBe(14)
  expect(m.thumb).not.toBe('rgba(0, 0, 0, 0)')
  expect(m.track).not.toBe('rgba(0, 0, 0, 0)')

  await page.screenshot({ path: 'test-results/result-scrollbar.png' })

  // light theme: the thumb must still differ from its track
  await page.evaluate(() => document.documentElement.classList.remove('dark'))
  const light = await grid.evaluate((el) => [getComputedStyle(el, '::-webkit-scrollbar-thumb').backgroundColor, getComputedStyle(el, '::-webkit-scrollbar-track').backgroundColor])
  expect(light[0]).not.toBe(light[1])
  await page.screenshot({ path: 'test-results/result-scrollbar-light.png' })
})

// One scrollbar for the whole app: the Query Editor (Monaco draws its own
// div scrollbars), the result grid and any other native scroll area must share
// the same width and thumb colour.
test('scrollbars: query editor, grid and the rest of the app look the same', async ({ page }) => {
  await blockRemoteFonts(page)
  await page.goto(APP_URL)
  await page.waitForSelector('#app > *', { timeout: 15_000 })
  await page.getByRole('button', { name: /Postgres/ }).first().click()
  await openDatabaseNode(page)
  await page.getByTitle('New SQL tab (Ctrl+T)').first().click()
  await page.locator('.view-lines').first().click()
  // enough lines and width that the editor scrolls both ways
  await page.evaluate(() => {
    const ed = (window as unknown as { __dsEditors?: { setValue(v: string): void }[] }).__dsEditors
    const lines = Array.from({ length: 200 }, (_, i) => `SELECT ${i} AS n, '${'x'.repeat(300)}' AS wide;`)
    ed?.[ed.length - 1]?.setValue(['SELECT * FROM perf_rows_1000;', ...lines].join(String.fromCharCode(10)))
  })
  await page.locator('.view-lines').first().click()
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Control+Enter')

  const pane = page.locator('[data-tab-pane][data-active="true"]')
  const grid = pane.locator('.rg-scroll')
  await expect(grid).toBeVisible()
  const vbar = pane.locator('.monaco-editor .monaco-scrollable-element > .scrollbar.vertical').first()
  const vslider = vbar.locator('> .slider')
  await expect(vslider).toBeVisible()

  const gridThumb = await grid.evaluate((el) => getComputedStyle(el, '::-webkit-scrollbar-thumb').backgroundColor)
  const gridTrack = await grid.evaluate((el) => getComputedStyle(el, '::-webkit-scrollbar-track').backgroundColor)

  // the Query Editor scrollbar
  const ed = await vbar.evaluate((bar) => {
    const s = bar.querySelector(':scope > .slider') as HTMLElement
    const cs = getComputedStyle(s)
    return { width: bar.getBoundingClientRect().width, thumb: cs.backgroundColor, radius: cs.borderTopLeftRadius, track: getComputedStyle(bar).backgroundColor }
  })
  expect(ed.width, 'editor scrollbar width').toBe(14)
  expect(ed.thumb, 'editor thumb = grid thumb').toBe(gridThumb)
  expect(ed.track, 'editor track = grid track').toBe(gridTrack)
  expect(ed.radius).not.toBe('0px')
  const hbar = pane.locator('.monaco-editor .monaco-scrollable-element > .scrollbar.horizontal').first()
  expect((await hbar.boundingBox())?.height, 'editor horizontal scrollbar height').toBe(14)

  // any other native scroll area in the app uses the same bar
  const other = await page.evaluate(() => {
    const d = document.createElement('div')
    d.style.cssText = 'position:fixed;left:0;top:0;width:200px;height:120px;overflow:scroll'
    d.innerHTML = '<div style="width:600px;height:600px"></div>'
    document.body.appendChild(d)
    const r = {
      bar: d.offsetWidth - d.clientWidth,
      thumb: getComputedStyle(d, '::-webkit-scrollbar-thumb').backgroundColor,
      track: getComputedStyle(d, '::-webkit-scrollbar-track').backgroundColor,
    }
    d.remove()
    return r
  })
  expect(other.bar, 'app-wide scrollbar width').toBe(14)
  expect(other.thumb).toBe(gridThumb)
  expect(other.track).toBe(gridTrack)

  await page.screenshot({ path: 'test-results/scrollbars-unified.png' })
})
