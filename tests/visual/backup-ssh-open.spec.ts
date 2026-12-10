import { expect, test, type Page } from '@playwright/test'
import { APP_URL, blockRemoteFonts } from './helpers'

// Backup & Restore on a connection that goes through an SSH tunnel, opened while
// the connection is CLOSED: the dialog opens it by itself (the dump tool needs
// the tunnel) instead of failing later with "open it first". When it cannot be
// opened, the dialog says why and offers Retry / Edit connection.
// Demo connection c1 "Postgres" goes through bastion.acme.io as app_ro.

const calls = (page: Page, cmd: string) =>
  page.evaluate((c) => (window as unknown as { __ipcCalls?: Record<string, number> }).__ipcCalls?.[c] ?? 0, cmd)

async function boot(page: Page, query: string) {
  await blockRemoteFonts(page)
  await page.goto(APP_URL + query)
  await page.waitForSelector('#app > *', { timeout: 15_000 })
  await page.waitForTimeout(300)
}

/** Close the SSH connection, then open Backup & Restore from its menu. */
async function openBackupOnClosed(page: Page) {
  const row = page.getByRole('button', { name: /Postgres/ }).first()
  await row.click()
  await page.waitForTimeout(400)
  await row.click({ button: 'right' })
  await page.getByRole('menuitem', { name: /Disconnect/ }).click()
  await page.waitForTimeout(400)
  await row.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Backup & Restore…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Backup & Restore' })
  await expect(dialog).toBeVisible()
  return dialog
}

test('a closed SSH connection is opened by the dialog itself', async ({ page }) => {
  await boot(page, '?slowConnect=900')
  const before = await calls(page, 'connect')
  const dialog = await openBackupOnClosed(page)

  // it says what it is doing while the tunnel opens
  const opening = dialog.locator('[data-backup-opening]')
  await expect(opening).toBeVisible()
  await expect(opening).toContainText('Opening Postgres through the SSH tunnel (app_ro@bastion.acme.io)')

  // then it is ready: method card + Back up enabled, the connection is open
  await expect(dialog.locator('.bk-method')).toBeVisible({ timeout: 10_000 })
  await expect(opening).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /Back up/ })).toBeEnabled()
  expect(await calls(page, 'connect')).toBe(before + 1)
  await expect(page.getByRole('button', { name: /Postgres/ }).first().locator('.conn-dot.on')).toHaveCount(1)
  await expect(dialog).not.toContainText('open it first')
})

test('when the tunnel cannot open, the dialog explains and Retry tries again', async ({ page }) => {
  // c1 starts open in the demo; every later connect attempt fails
  await boot(page, '?connectFail=c1&connectFailMsg=' + encodeURIComponent('ssh tunnel error: authentication failed for app_ro@bastion.acme.io'))
  const dialog = await openBackupOnClosed(page)

  const fail = dialog.locator('[data-backup-open-error]')
  await expect(fail).toBeVisible()
  await expect(fail).toContainText('needs this connection open')
  await expect(fail).toContainText('SSH tunnel')
  await expect(fail).toContainText('authentication failed for app_ro@bastion.acme.io')
  // nothing to run while closed
  await expect(dialog.locator('.bk-method')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /Back up/ })).toHaveCount(0)

  const n = await calls(page, 'connect')
  await fail.getByRole('button', { name: 'Retry' }).click()
  await expect.poll(() => calls(page, 'connect')).toBe(n + 1)
  await expect(fail).toBeVisible()

  // Edit connection opens the connection form
  await fail.getByRole('button', { name: 'Edit connection' }).click()
  await expect(page.getByRole('dialog').filter({ hasText: /Connection name|Test connection/ }).first()).toBeVisible()
})
