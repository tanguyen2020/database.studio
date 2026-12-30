import { expect, test } from '@playwright/test'
import { APP_URL, blockRemoteFonts } from './helpers'

// MariaDB User Manager: roles have no host, so they are shown and dropped by bare
// name (DROP ROLE), and the Add Account fields line up.
test('MariaDB: accounts and roles are listed and managed; Add Account lines up', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await blockRemoteFonts(page)
  await page.goto(APP_URL)
  await page.getByText('10.0.3.8:3306', { exact: false }).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Users & Privileges…' }).click()

  const accounts = page.getByRole('listbox', { name: 'Accounts' })
  await expect(accounts.getByRole('option')).toHaveCount(3)
  await expect(accounts.getByRole('option', { name: /app@%/ })).toBeVisible()
  const role = accounts.getByRole('option', { name: /read_only/ })
  await expect(role).not.toContainText('@')

  // a role cannot sign in: no password / lock controls
  await accounts.getByRole('option', { name: /app@%/ }).click()
  await expect(page.getByText('Lock account', { exact: true })).toBeVisible()
  await role.click()
  await expect(page.getByText('Lock account', { exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'Drop role…' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Drop role' }).click()
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __ipcSqlLog?: string[] }).__ipcSqlLog ?? []))
    .toContain("DROP ROLE 'read_only'")

  await page.getByRole('button', { name: 'New account' }).click()
  const dlg = page.getByRole('dialog')
  const user = dlg.getByLabel('User Name')
  const host = dlg.getByLabel('Host')
  const [u, h] = [(await user.boundingBox())!, (await host.boundingBox())!]
  expect(Math.abs(u.y - h.y)).toBeLessThan(1)
  expect(Math.abs(u.width - h.width)).toBeLessThan(1.5)
  const p = (await dlg.getByLabel('Authentication plugin').boundingBox())!
  expect(Math.abs(p.x - u.x)).toBeLessThan(1)
  await page.screenshot({ path: test.info().outputPath('add-account.png') })

  await user.fill('exporter')
  await dlg.getByLabel('Authentication plugin').selectOption('ed25519')
  await dlg.getByLabel('Password', { exact: true }).fill('pw')
  await expect(dlg.locator('pre')).toHaveText("CREATE USER 'exporter'@'%' IDENTIFIED VIA ed25519 USING PASSWORD('••••••')")
  expect(errors).toEqual([])
})
