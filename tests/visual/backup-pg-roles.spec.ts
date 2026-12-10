import { expect, test, type Page } from '@playwright/test'
import { APP_URL, blockRemoteFonts, openDatabaseNode } from './helpers'

// PostgreSQL restore: a dump's OWNER TO / GRANT lines name roles, and roles are
// server-wide — a server that lacks one fails the restore ("role … does not
// exist"). The Restore tab reads the file first, says which roles are missing,
// and lets the user pick: keep ownership / skip ownership & privileges / create
// the missing roles. The demo answers with `?pgRolesMissing=odoo15`.

const progressWindow = (page: Page) => page.getByRole('dialog', { name: /^(Backup|Restore) of / })
const lastOptions = (page: Page) =>
  page.evaluate(() => (window as unknown as { __ipcCalls?: Record<string, number> }).__ipcCalls?.backup_pg_roles ?? 0)

async function openRestore(page: Page, query: string) {
  await blockRemoteFonts(page)
  await page.goto(APP_URL + query)
  await page.waitForSelector('#app > *', { timeout: 15_000 })
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: /Postgres/ }).first().click()
  await page.waitForTimeout(500)
  await openDatabaseNode(page)
  await page.getByRole('treeitem', { name: /\bcurrent$/ }).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Backup & Restore…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Backup & Restore' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('tab', { name: /Restore/ }).click()
  await dialog.getByLabel('Backup file to restore').fill('C:\\backups\\hrm_2026-12-10.sql')
  return dialog
}

async function restoreAndRead(page: Page, dialog: ReturnType<Page['locator']>) {
  await dialog.getByRole('button', { name: /^Restore$/ }).click()
  const win = progressWindow(page)
  await expect(win).toBeVisible()
  await expect(win).toContainText(/Restore (complete|failed)/, { timeout: 10_000 })
  const text = (await win.innerText()) ?? ''
  await win.getByRole('button', { name: 'Close', exact: true }).click()
  return text
}

test('missing roles are named before the restore, and Skip gets past them', async ({ page }) => {
  const dialog = await openRestore(page, '?pgRolesMissing=odoo15')
  const roles = dialog.locator('[data-backup-roles]')
  await expect(roles).toBeVisible()
  // the file was read and the server checked
  await expect(roles.locator('[data-roles-missing]')).toContainText('odoo15', { timeout: 10_000 })
  expect(await lastOptions(page)).toBeGreaterThan(0)
  // the choice that always works is picked for the user
  await expect(roles.locator('[data-roles-mode="skip"]')).toHaveAttribute('aria-checked', 'true')
  await expect(roles.locator('[data-roles-mode="skip"]')).toContainText('belong to app_ro')

  const text = await restoreAndRead(page, dialog)
  expect(text).toContain('Restore complete')
  expect(text).toContain('Left out 42 ownership / privilege statements')
})

test('Keep ownership fails on a missing role; Create missing roles restores it', async ({ page }) => {
  let dialog = await openRestore(page, '?pgRolesMissing=odoo15')
  const roles = dialog.locator('[data-backup-roles]')
  await expect(roles.locator('[data-roles-missing]')).toContainText('odoo15', { timeout: 10_000 })
  await roles.locator('[data-roles-mode="keep"]').click()
  await expect(roles.locator('[data-roles-mode="keep"]')).toHaveAttribute('aria-checked', 'true')
  await expect(roles.locator('[data-roles-missing]')).toContainText('will fail')
  const failed = await restoreAndRead(page, dialog)
  expect(failed).toContain('Restore failed')
  expect(failed).toContain('this server does not have: odoo15')
  expect(failed).toContain('Nothing was restored')

  // again, creating the missing role
  await page.getByRole('treeitem', { name: /\bcurrent$/ }).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Backup & Restore…' }).click()
  dialog = page.getByRole('dialog', { name: 'Backup & Restore' })
  await dialog.getByRole('tab', { name: /Restore/ }).click()
  await dialog.getByLabel('Backup file to restore').fill('C:\\backups\\hrm_2026-12-10.sql')
  const roles2 = dialog.locator('[data-backup-roles]')
  await expect(roles2.locator('[data-roles-missing]')).toContainText('odoo15', { timeout: 10_000 })
  await roles2.locator('[data-roles-mode="create"]').press('Enter')
  await expect(roles2.locator('[data-roles-mode="create"]')).toHaveAttribute('aria-checked', 'true')
  const created = await restoreAndRead(page, dialog)
  expect(created).toContain('Restore complete')
  expect(created).toContain('Created 1 missing role without login: odoo15')
})

test('a file whose roles all exist keeps ownership', async ({ page }) => {
  const dialog = await openRestore(page, '')
  const roles = dialog.locator('[data-backup-roles]')
  await expect(roles.locator('[data-roles-ok]')).toBeVisible({ timeout: 10_000 })
  await expect(roles.locator('[data-roles-missing]')).toHaveCount(0)
  await expect(roles.locator('[data-roles-mode="keep"]')).toHaveAttribute('aria-checked', 'true')
})
