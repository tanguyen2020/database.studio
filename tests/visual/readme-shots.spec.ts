import { expect, test, type Page } from '@playwright/test'
import { APP_URL, blockRemoteFonts, openDatabaseNode } from './helpers'

// The screenshots in README.md (docs/screenshots/*.png), taken from the demo build.
// Not part of the normal e2e run — refresh them with:
//   DS_SHOTS=1 npx playwright test readme-shots --workers=1
// Each shot is 1440×900 at 2× (2880×1800 files), dark theme unless named "-light".

test.skip(!process.env.DS_SHOTS, 'README screenshots — run with DS_SHOTS=1')
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

const OUT = 'docs/screenshots/'

async function open(page: Page, query = '', theme: 'dark' | 'light' = 'dark') {
  await page.addInitScript((t) => localStorage.setItem('theme', t), theme)
  await blockRemoteFonts(page)
  const q = query ? `${query}&noTabs=1` : '?noTabs=1'
  await page.goto(APP_URL + q, { timeout: 180_000 })
  await page.waitForSelector('#app > *', { timeout: 60_000 })
  await page.waitForTimeout(500)
}

/** wait for animations / fonts to settle, then shoot the whole window */
async function shot(page: Page, name: string) {
  await page.mouse.move(1, 1)
  // toasts ("Query returned 3 rows") would sit over the picture
  for (const t of await page.locator('div[style*="animation:slidein"]').all()) await t.click().catch(() => {})
  await page.waitForTimeout(700)
  await page.screenshot({ path: OUT + name })
}

async function postgresTree(page: Page) {
  await page.locator('[data-conn-id="c1"]').click()
  await page.waitForTimeout(400)
  await openDatabaseNode(page)
  await page.getByText('public', { exact: true }).first().dblclick()
  await page.waitForTimeout(300)
  await page.getByText('Tables', { exact: true }).first().dblclick()
  await page.waitForTimeout(300)
}

async function queryEditor(page: Page) {
  await postgresTree(page)
  await page.getByTitle(/^Query console/).first().click()
  const editor = page.locator('[data-tab-pane][data-active="true"] .view-lines')
  await expect(editor).toBeVisible()
  await editor.click()
  await page.keyboard.type('SELECT id, first_name, last_name, email, gpa, status\nFROM students\nWHERE gpa >= 3.0\nORDER BY gpa DESC;')
  await page.keyboard.press('F5')
  await expect(page.getByText(/Rows 1–\d+ of/).first()).toBeVisible()
}

test('welcome', async ({ page }) => {
  await open(page)
  await shot(page, 'welcome.png')
})

test('system picker + connection form', async ({ page }) => {
  await open(page)
  await page.getByTitle(/^New connection/).first().click()
  await page.waitForTimeout(500)
  await shot(page, 'system-picker.png')
  await page.locator('.picker-card[title="PostgreSQL"]').click()
  await page.waitForTimeout(500)
  await shot(page, 'connection-form.png')
})

test('query editor dark', async ({ page }) => {
  await open(page)
  await queryEditor(page)
  await shot(page, 'query-editor-dark.png')
})

test('query editor light', async ({ page }) => {
  await open(page, '', 'light')
  await queryEditor(page)
  await shot(page, 'query-editor-light.png')
})

test('explain', async ({ page }) => {
  await open(page)
  await postgresTree(page)
  await page.getByTitle(/^Query console/).first().click()
  const editor = page.locator('[data-tab-pane][data-active="true"] .view-lines')
  await editor.click()
  await page.keyboard.type('SELECT * FROM enrollments WHERE status = 5')
  await page.getByRole('button', { name: 'Explain' }).first().click()
  await expect(page.getByText('Hash join', { exact: true }).first()).toBeVisible()
  await shot(page, 'explain.png')
})

test('open data', async ({ page }) => {
  await open(page)
  await postgresTree(page)
  await page.getByRole('treeitem', { name: /students/ }).first().dblclick()
  await expect(page.getByRole('button', { name: 'Insert row', exact: true }).first()).toBeVisible({ timeout: 10_000 })
  const cell = page.locator('.grid-row td:not(:first-child)').nth(1)
  await cell.dblclick()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('Annabelle')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await shot(page, 'open-data.png')
})

test('table designer', async ({ page }) => {
  await open(page)
  await postgresTree(page)
  await page.getByRole('treeitem', { name: /students/ }).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Design Table' }).first().click()
  await expect(page.getByRole('columnheader', { name: 'Column' }).first()).toBeVisible()
  await shot(page, 'table-designer.png')
})

test('er diagram', async ({ page }) => {
  await open(page)
  await page.locator('[data-conn-id="c1"]').click()
  await page.waitForTimeout(400)
  await openDatabaseNode(page)
  await page.getByText('public', { exact: true }).first().click({ button: 'right' })
  await page.getByText('View ER Diagram', { exact: true }).first().click()
  await expect(page.locator('.svelte-flow__node[data-id="students"]')).toBeVisible()
  await page.waitForTimeout(600)
  await page.locator('.svelte-flow__node[data-id="enrollments"]').hover({ position: { x: 60, y: 12 } })
  await page.waitForTimeout(500)
  await page.screenshot({ path: OUT + 'er-diagram.png' })
})

test('schema compare', async ({ page }) => {
  await open(page, '?compareDrift=1')
  await page.keyboard.press('Control+p')
  await page.getByPlaceholder('Type a command or search…').fill('compare')
  await page.getByText('Compare schemas…').first().click()
  await page.waitForTimeout(300)
  for (const [title, label] of [
    ['Source connection', 'Postgres (postgres)'],
    ['Target connection', 'Staging Postgres (postgres)'],
  ]) {
    await page.getByTitle(title, { exact: true }).click()
    await page.getByRole('option', { name: label, exact: true }).first().click()
  }
  await expect(page.getByText('Reading both schemas…')).toHaveCount(0, { timeout: 20_000 })
  await page.waitForTimeout(500)
  await page.getByText('students', { exact: true }).first().click()
  await expect(page.locator('.view-lines').filter({ hasText: 'ALTER TABLE' }).first()).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(400)
  await shot(page, 'schema-compare.png')
})

test('users', async ({ page }) => {
  await open(page)
  await page.locator('[data-conn-id="c1"]').click({ button: 'right' })
  await page.getByText('Users & Privileges…', { exact: true }).click()
  await expect(page.getByText('Login/Group Roles').last()).toBeVisible()
  await page.waitForTimeout(800)
  await shot(page, 'users.png')
})

test('backup', async ({ page }) => {
  await open(page)
  await page.locator('[data-conn-id="c1"]').click({ button: 'right' })
  await page.getByText('Backup & Restore…', { exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Backup & Restore' })).toBeVisible()
  await page.waitForTimeout(800)
  await shot(page, 'backup.png')
})

test('duckdb', async ({ page }) => {
  await open(page, '?duckdb=1')
  const conn = page.getByRole('button', { name: /Warehouse DuckDB/ })
  await conn.click()
  await conn.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'DuckDB Overview' }).click()
  await expect(page.getByTestId('duckdb-home')).toBeVisible()
  await page.waitForTimeout(800)
  await shot(page, 'duckdb.png')
})

test('kafka', async ({ page }) => {
  await open(page)
  await page.locator('[data-conn-id="c5"]').click()
  await expect(page.locator('[data-kafka-topic-view]').locator('tbody tr').first()).toBeVisible({ timeout: 10_000 })
  await page.waitForTimeout(600)
  await shot(page, 'kafka.png')
})

test('nats', async ({ page }) => {
  await open(page)
  await page.locator('[data-conn-id="c6"]').click()
  await expect(page.locator('[data-nats-subject-view]').locator('tbody tr').first()).toBeVisible({ timeout: 10_000 })
  await page.waitForTimeout(600)
  await shot(page, 'nats.png')
})

test('rabbitmq', async ({ page }) => {
  await open(page, '?rabbitmq=1')
  await page.locator('[data-conn-id="rmq1"]').click()
  const ws = page.locator('[data-stream-shell="rabbitmq"]')
  await expect(ws).toBeVisible({ timeout: 10_000 })
  await ws.getByRole('grid', { name: 'Queues' }).locator('tbody tr').filter({ hasText: 'orders.created' }).click()
  await expect(page.locator('[data-rabbit-queue="orders.created"]')).toBeVisible()
  await page.waitForTimeout(1200)
  await shot(page, 'rabbitmq.png')
})

test('redis', async ({ page }) => {
  await open(page)
  await page.locator('[data-conn-id="c4"]').click()
  const shell = page.locator('[data-stream-shell="redis"]')
  const grid = shell.getByRole('grid', { name: 'Keys' })
  await expect(grid.getByText('leaderboard')).toBeVisible({ timeout: 10_000 })
  await grid.getByText('leaderboard').click()
  await page.waitForTimeout(800)
  await shot(page, 'redis.png')
})

test('elasticsearch', async ({ page }) => {
  await open(page, '?elasticsearch=1')
  await page.getByRole('button', { name: /Elasticsearch 10\.0\.12\.7:9200/ }).click()
  await expect(page.getByTestId('es-summary')).toContainText('Elasticsearch', { timeout: 10_000 })
  await page.getByTestId('es-explorer').getByRole('treeitem').filter({ hasText: 'orders' }).first().click()
  await expect(page.getByTestId('es-index-view').getByTestId('es-hits')).toContainText('hits')
  await page.waitForTimeout(800)
  await shot(page, 'elasticsearch.png')
})

test('mcp settings', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: /Settings/ }).first().click()
  await page.getByRole('button', { name: 'MCP', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('input[type="checkbox"]').first().check()
  await expect(dialog.getByText(/Running at/)).toBeVisible()
  const rows = dialog.locator('.mcp-conns tbody tr')
  await rows.nth(0).locator('input[type="checkbox"]').first().check()
  await rows.nth(1).locator('input[type="checkbox"]').first().check()
  // back to the top of the MCP page: the switch, the address and the token
  await dialog.evaluate((d) => d.querySelectorAll('*').forEach((e) => { if ((e as HTMLElement).scrollTop) (e as HTMLElement).scrollTop = 0 }))
  await page.waitForTimeout(500)
  await shot(page, 'mcp.png')
})

test('mcp approval', async ({ page }) => {
  await open(page, '?mcpApprove=1')
  await expect(page.getByRole('dialog', { name: 'MCP approval' })).toBeVisible({ timeout: 8000 })
  await shot(page, 'mcp-approval.png')
})

test('data transfer', async ({ page }) => {
  await open(page, '?transferDemo=1')
  await page.locator('[data-conn-id="c1"]').click()
  await page.waitForTimeout(400)
  await openDatabaseNode(page)
  await page.getByRole('treeitem', { name: /public/ }).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Transfer Data To…' }).click()
  const dlg = page.getByRole('dialog', { name: 'Transfer data' })
  await dlg.getByRole('checkbox', { name: 'students', exact: true }).check()
  await dlg.getByRole('checkbox', { name: 'enrollments', exact: true }).check()
  await dlg.locator('select').first().selectOption({ label: 'Staging Postgres · postgres' })
  await dlg.getByRole('button', { name: 'Preview order' }).click()
  await page.waitForTimeout(500)
  await shot(page, 'data-transfer.png')
})

test('data compare', async ({ page }) => {
  await open(page, '?compareDemo=1')
  await postgresTree(page)
  await page.getByText('students').first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Compare Data…' }).click()
  const dc = page.locator('.dc')
  const tgt = dc.locator('.dc-side').nth(1)
  await tgt.getByRole('combobox', { name: 'Target connection' }).selectOption({ label: 'Staging Postgres · postgres' })
  await tgt.getByRole('combobox', { name: 'Target schema' }).selectOption('public')
  await tgt.getByRole('combobox', { name: 'Target table' }).selectOption('students')
  await dc.getByRole('button', { name: 'Compare' }).click()
  await page.waitForTimeout(1200)
  await shot(page, 'data-compare.png')
})

test('export connections', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Export connections' }).click()
  const dlg = page.getByRole('dialog', { name: 'Export connections' })
  await expect(dlg).toBeVisible()
  await dlg.getByLabel('File password', { exact: true }).fill('correct horse battery')
  await dlg.getByLabel('Repeat the file password').fill('correct horse battery')
  await shot(page, 'export-connections.png')
})

test('import connections', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Import connections' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.waitForTimeout(500)
  await shot(page, 'import-connections.png')
})
