<script lang="ts">
  import './um.css'
  import PendingBar from './PendingBar.svelte'
  import Chevron from '$lib/components/Chevron.svelte'
  import Icon from '$lib/components/Icon.svelte'
  // MySQL / MariaDB User Manager (U2). Account = user@host. One component adapts
  // by tab.systemType: MariaDB has a real is_role flag + roles_mapping + `SET
  // DEFAULT ROLE … FOR`; MySQL has neither. Tabs: General (plugin/password/lock/
  // rename/drop) · Privileges (per-database grid §1.8.2 with presets) · Roles ·
  // Grants (raw SHOW GRANTS). Mutations run via exec_statement (TEXT protocol —
  // never exec_params, which would hit MySQL error 1295 on CREATE USER/GRANT).
  import { untrack } from 'svelte'
  import * as ipc from '$lib/ipc'
  import * as ContextMenu from '$lib/components/ui/context-menu'
  import DropConfirm from './DropConfirm.svelte'
  import { toasts } from '$lib/stores/toast.svelte'
  import { myUserWizard } from '$lib/stores/myuser.svelte'
  import { grantWizard } from '$lib/stores/grantwizard.svelte'
  import CodeView from '$lib/components/editor/CodeView.svelte'
  import { editorLanguageId } from '$lib/editor/dialect'
  import {
    accessStatement,
    acct,
    alterPassword,
    dbPreset,
    dropUser,
    grantColumn,
    grantRole,
    lockAccount,
    MYSQL_GRID_COLUMNS,
    revokeColumn,
    revokeRole,
    setDefaultRole,
    type PresetKind,
  } from '$lib/users/mysql'
  import PrivilegeGrid from './PrivilegeGrid.svelte'
  import PrincipalHeader from './PrincipalHeader.svelte'
  import ManagerHeader from './ManagerHeader.svelte'
  import Avatar from './Avatar.svelte'
  import { CARD, CARD_TITLE, EXPLAINER } from './ui'
  import type { TabState } from '$lib/types'

  interface Props {
    tab: TabState
  }
  let { tab }: Props = $props()
  // A MySQL profile may point at a MariaDB server: only MariaDB reports is_role,
  // and the SQL below has to match the server, not the profile.
  let serverIsMaria = $state(false)
  const system = $derived(serverIsMaria || tab.systemType === 'mariadb' ? 'mariadb' : 'mysql')
  const cid = $derived(tab.connectionId)

  type Row = Record<string, unknown>
  let accounts = $state<Row[]>([])
  let schemaPrivs = $state<Row[]>([])
  let tablePrivs = $state<Row[]>([])
  let globalPrivs = $state<Row[]>([])
  let roleRows = $state<Row[]>([])
  let databases = $state<string[]>([])
  let loading = $state(false)
  let refreshing = $state(false)
  let error = $state<string | null>(null)
  let selectedKey = $state<string>('')
  let detailTab = $state<'general' | 'admin' | 'privileges' | 'access' | 'roles' | 'showgrants'>('general')
  let showGrants = $state<string>('')
  // Global (administrative) privileges checklist — granted ON *.*.
  const GLOBAL_PRIVS = [
    'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'CREATE', 'DROP', 'INDEX', 'ALTER', 'CREATE VIEW', 'SHOW VIEW',
    'CREATE ROUTINE', 'ALTER ROUTINE', 'EXECUTE', 'EVENT', 'TRIGGER', 'REFERENCES', 'LOCK TABLES',
    'CREATE TEMPORARY TABLES', 'CREATE USER', 'RELOAD', 'PROCESS', 'SHOW DATABASES', 'REPLICATION CLIENT',
    'REPLICATION SLAVE', 'SUPER', 'FILE', 'SHUTDOWN', 'GRANT OPTION',
  ]
  let pending = $state<string[]>([])
  let executing = $state(false)

  const boolY = (v: unknown) => v === true || v === 1 || v === '1' || v === 'Y' || v === 't'
  const isRole = (r: Row) => boolY(r.is_role)
  // a MariaDB role has no host: it is shown and addressed by its bare name
  const hostOf = (r: Row): string | null => (isRole(r) ? null : String(r.host))
  const nameOf = (user: string, host: string | null) => (host === null ? user : `${user}@${host}`)
  const keyOf = (r: Row) => nameOf(String(r.user), hostOf(r))
  // where an account may connect from, in words
  const hostLabel = (h: string) => (h === '%' ? 'Any host' : h === 'localhost' || h === '127.0.0.1' || h === '::1' ? 'This server only' : h.includes('%') ? `Hosts matching ${h}` : `From ${h}`)
  let listFilter = $state('')
  const shownAccounts = $derived(accounts.filter((a) => keyOf(a).toLowerCase().includes(listFilter.trim().toLowerCase())))

  async function load() {
    if (!cid) return
    loading = true
    error = null
    try {
      const u = await ipc.usersView(cid, 'users')
      serverIsMaria = u.rows.some((r) => 'is_role' in r)
      const roleView = system === 'mariadb' ? 'roles_mapping' : 'role_edges'
      const [sp, tp, gp, rr, sc] = await Promise.all([
        ipc.usersView(cid, 'schema_privs').catch(() => ({ rows: [] as Row[] })),
        ipc.usersView(cid, 'table_privs').catch(() => ({ rows: [] as Row[] })),
        ipc.usersView(cid, 'global_privs').catch(() => ({ rows: [] as Row[] })),
        ipc.usersView(cid, roleView).catch(() => ({ rows: [] as Row[] })),
        ipc.listSchemas(cid).catch(() => []),
      ])
      accounts = u.rows
      schemaPrivs = sp.rows
      tablePrivs = tp.rows
      globalPrivs = gp.rows
      roleRows = rr.rows
      databases = sc.map((s) => s.name)
      if (!selectedKey || !accounts.some((a) => keyOf(a) === selectedKey)) {
        const focus = (tab.state as { focus?: string }).focus
        selectedKey = focus && accounts.some((a) => keyOf(a) === focus) ? focus : accounts[0] ? keyOf(accounts[0]) : ''
      }
    } catch (e) {
      error = String(e)
    } finally {
      loading = false
    }
  }

  async function refresh() {
    if (refreshing) return
    refreshing = true
    try {
      await load()
    } finally {
      refreshing = false
    }
  }

  $effect(() => {
    void cid
    untrack(() => void load())
  })

  // Grant-right-after-create: reload, select the new account, open the wizard.
  $effect(() => {
    const req = grantWizard.afterCreate
    if (req && req.connId === cid) untrack(() => void handleAfterCreate(req.principal))
  })
  async function handleAfterCreate(principal: string) {
    grantWizard.afterCreate = null
    await load()
    if (accounts.some((a) => keyOf(a) === principal)) {
      selectedKey = principal
      detailTab = 'privileges'
      openGrantWizard()
    }
  }

  const selectedAcct = $derived(accounts.find((a) => keyOf(a) === selectedKey))
  const selUser = $derived(selectedAcct ? String(selectedAcct.user) : '')
  const selHost = $derived(selectedAcct ? hostOf(selectedAcct) : '')
  const selLit = $derived(selectedAcct ? acct(selUser, selHost) : '')
  // how information_schema spells the same principal (a role is 'name'@'')
  const selGrantee = $derived(selectedAcct ? acct(selUser, selHost ?? '') : '')

  // ---- Privilege grid §1.8.2 (full columns, clickable, inherited) -----------
  type CellState = 'none' | 'direct' | 'partial' | 'inherited' | 'deny'

  // role accounts the user is a member of (mysql: role_edges; mariadb: roles_mapping).
  function rolesOf(): string[] {
    if (system === 'mariadb') return grantedRoles.map((r) => acct(r, ''))
    return roleRows
      .filter((r) => String(r.member_user) === selUser && String(r.member_host) === selHost)
      .map((r) => acct(String(r.role_user), String(r.role_host)))
  }
  function directOf(grantee: string, db: string | null, priv: string): 'none' | 'direct' | 'partial' {
    // MariaDB 10.5+ accepts REPLICATION CLIENT but reports it as BINLOG MONITOR
    const same = (p: string) => p === priv || (priv === 'REPLICATION CLIENT' && p === 'BINLOG MONITOR')
    if (db == null) return globalPrivs.some((g) => String(g.grantee) === grantee && same(String(g.privilege_type))) ? 'direct' : 'none'
    if (schemaPrivs.some((g) => String(g.grantee) === grantee && String(g.table_schema) === db && String(g.privilege_type) === priv)) return 'direct'
    if (tablePrivs.some((g) => String(g.grantee) === grantee && String(g.table_schema) === db && String(g.privilege_type) === priv)) return 'partial'
    return 'none'
  }
  function cellState(db: string | null, priv: string): CellState {
    const d = directOf(selGrantee, db, priv)
    if (d !== 'none') return d
    if (rolesOf().some((r) => directOf(r, db, priv) !== 'none')) return 'inherited'
    return 'none'
  }
  function cellTip(db: string | null, priv: string): string {
    if (cellState(db, priv) === 'inherited') {
      const r = rolesOf().find((x) => directOf(x, db, priv) !== 'none')
      return `via role ${r ?? ''}`
    }
    return priv
  }

  // ---- Access overview (native: 'user'@'host' grants, server-wide) -----------
  // MySQL/MariaDB store all grants centrally (mysql.*), so no per-database
  // connection is needed: global (*.*) + per-database (db.*) + a table summary,
  // including privileges inherited through granted roles.
  const accessPrincipals = $derived([selGrantee, ...rolesOf()])
  type MyDbAccess = { db: string; schemaPrivs: string[]; tablePrivs: { priv: string; n: number }[]; inherited: boolean }
  const globalAccess = $derived.by<{ privs: string[]; inherited: boolean }>(() => {
    const privs: string[] = []
    let inherited = false
    for (const g of globalPrivs) {
      const grantee = String(g.grantee)
      if (!accessPrincipals.includes(grantee)) continue
      const p = String(g.privilege_type)
      if (!privs.includes(p)) privs.push(p)
      if (grantee !== selGrantee) inherited = true
    }
    return { privs, inherited }
  })
  const dbAccess = $derived.by<MyDbAccess[]>(() => {
    const map = new Map<string, MyDbAccess>()
    const ensure = (db: string) => {
      let e = map.get(db)
      if (!e) { e = { db, schemaPrivs: [], tablePrivs: [], inherited: false }; map.set(db, e) }
      return e
    }
    for (const g of schemaPrivs) {
      const grantee = String(g.grantee)
      if (!accessPrincipals.includes(grantee)) continue
      const e = ensure(String(g.table_schema))
      const p = String(g.privilege_type)
      if (!e.schemaPrivs.includes(p)) e.schemaPrivs.push(p)
      if (grantee !== selGrantee) e.inherited = true
    }
    const tblCount = new Map<string, Map<string, number>>()
    for (const g of tablePrivs) {
      const grantee = String(g.grantee)
      if (!accessPrincipals.includes(grantee)) continue
      const db = String(g.table_schema)
      const p = String(g.privilege_type)
      ensure(db)
      if (grantee !== selGrantee) ensure(db).inherited = true
      if (!tblCount.has(db)) tblCount.set(db, new Map())
      const m = tblCount.get(db)!
      m.set(p, (m.get(p) ?? 0) + 1)
    }
    for (const [db, m] of tblCount) ensure(db).tablePrivs = [...m].map(([priv, n]) => ({ priv, n }))
    return [...map.values()].sort((a, b) => a.db.localeCompare(b.db))
  })
  function onCell(db: string | null, priv: string, st: CellState) {
    if (!selectedAcct) return
    pending = [...pending, st === 'none' || st === 'partial' ? grantColumn(db, priv, selUser, selHost) : revokeColumn(db, priv, selUser, selHost)]
  }
  const gridScopes = $derived([{ value: '*', label: '*.* (Global)' }, ...databases.map((d) => ({ value: d, label: d }))])
  const scopeDb = (v: string) => (v === '*' ? null : v)
  const gridPresets = [
    { kind: 'read-only', label: 'R' },
    { kind: 'read-write', label: 'RW' },
    { kind: 'read-write-execute', label: 'RW+X' },
    { kind: 'full', label: 'Full' },
    { kind: 'revoke-all', label: 'Revoke', danger: true },
  ]

  function applyPreset(db: string | null, kind: PresetKind) {
    if (!selectedAcct) return
    pending = [...pending, dbPreset(kind, db, selUser, selHost)]
  }

  let showMatrix = $state(false)
  function openGrantWizard() {
    if (!selectedAcct || !cid) return
    const c = cid
    const u = selUser
    const h = selHost
    grantWizard.show({
      title: 'Grant access',
      role: nameOf(u, h),
      // Database → Table: pick a database (or *), then the whole database (db.*)
      // or a specific table (db.table). MySQL/MariaDB have no DENY (Grant/Revoke).
      scopeLabel: 'Database / table',
      scopes: [],
      scope2Label: 'Database',
      scopes2: ['*', ...databases],
      scope2Default: [],
      loadScopes: async (dbs) => {
        const out: string[] = []
        for (const db of dbs) {
          if (db === '*') {
            out.push('*') // ON *.* (all databases)
            continue
          }
          out.push(`${db}.*`) // whole database (db.*)
          const tbls = await ipc.listTables(c, db).catch(() => [])
          for (const t of tbls) out.push(`${db}.${t.name}`)
        }
        return out
      },
      levels: [
        { kind: 'read-only', label: 'Read-only', desc: 'SELECT' },
        { kind: 'read-write', label: 'Read-Write', desc: 'SELECT + INSERT / UPDATE / DELETE' },
        { kind: 'read-write-execute', label: 'Read-Write + Execute', desc: 'Read-Write + EXECUTE' },
        { kind: 'full', label: 'Full', desc: 'ALL PRIVILEGES' },
      ],
      actions: [
        { kind: 'grant', label: 'Grant' },
        { kind: 'revoke', label: 'Revoke', danger: true },
      ],
      build: (kind, scope, extra) => [accessStatement(extra?.action === 'revoke' ? 'revoke' : 'grant', kind, scope, u, h)],
      onApply: (stmts) => (pending = [...pending, ...stmts]),
    })
  }

  // ---- General --------------------------------------------------------------
  let newPassword = $state('')
  function queuePassword() {
    if (!selectedAcct || !newPassword) return
    pending = [...pending, alterPassword(selUser, selHost, newPassword, String(selectedAcct.plugin ?? ''))]
    newPassword = ''
  }
  function queueLock(locked: boolean) {
    if (!selectedAcct) return
    pending = [...pending, lockAccount(selUser, selHost, locked)]
  }

  // Quick drop from the account list (context menu / row button) — confirm then
  // DROP USER immediately and reload.
  let dropTarget = $state<{ user: string; host: string | null } | null>(null)
  let dropping = $state(false)
  async function doDrop() {
    if (!cid || !dropTarget || dropping) return
    dropping = true
    try {
      const res = await ipc.execStatement(cid, dropUser(dropTarget.user, dropTarget.host), 0)
      if (!res.ok) {
        toasts.error(res.error?.message ?? 'error')
        return
      }
      toasts.success(`Dropped ${nameOf(dropTarget.user, dropTarget.host)}`, system)
      dropTarget = null
      await load()
    } catch (e) {
      toasts.error(String(e))
    } finally {
      dropping = false
    }
  }

  async function loadShowGrants() {
    if (!cid || !selectedAcct) return
    const r = await ipc.usersView(cid, 'grants_for', selLit).catch(() => ({ rows: [] as Row[] }))
    showGrants = r.rows.map((x) => String(Object.values(x)[0] ?? '')).join(';\n') + (r.rows.length ? ';' : '')
  }

  // ---- Roles ----------------------------------------------------------------
  let grantRoleName = $state('')
  let grantAdmin = $state(false)
  const grantedRoles = $derived(
    system === 'mariadb'
      ? roleRows.filter((r) => String(r.member_user) === selUser && String(r.member_host) === (selHost ?? '')).map((r) => String(r.role))
      : roleRows.filter((r) => String(r.member_user) === selUser && String(r.member_host) === selHost).map((r) => String(r.role_user)),
  )
  // role candidates: MariaDB roles = accounts with is_role; MySQL = any account
  const roleCandidates = $derived(
    system === 'mariadb' ? accounts.filter((a) => isRole(a)).map((a) => String(a.user)) : accounts.map((a) => String(a.user)),
  )
  function queueGrantRole() {
    if (!selectedAcct || !grantRoleName) return
    pending = [...pending, grantRole(grantRoleName, selUser, selHost, grantAdmin)]
    grantRoleName = ''
    grantAdmin = false
  }
  function queueRevokeRole(role: string) {
    if (!selectedAcct) return
    pending = [...pending, revokeRole(role, selUser, selHost)]
  }
  function queueDefaultRole(role: string) {
    if (!selectedAcct || !role) return
    pending = [...pending, setDefaultRole(system, role, selUser, selHost)]
  }

  // ---- Execute --------------------------------------------------------------
  async function execute() {
    if (!cid || !pending.length || executing) return
    executing = true
    try {
      // stop at the first failure and keep it (and what follows) pending
      const queue = [...pending]
      let failed: string | null = null
      while (queue.length) {
        const res = await ipc.execStatement(cid, queue[0], 0)
        if (!res.ok) {
          failed = res.error?.message ?? 'error'
          break
        }
        queue.shift()
      }
      if (failed) toasts.error(failed)
      else toasts.success('Applied', system)
      pending = queue
      await load()
    } catch (e) {
      toasts.error(String(e))
    } finally {
      executing = false
    }
  }
  const discard = () => (pending = [])
</script>

<div class="um" style="flex:1;display:flex;flex-direction:column;min-height:0">
  <ManagerHeader {system} connectionId={cid} title="Users and Privileges" count={accounts.length} countLabel={accounts.length === 1 ? 'account' : 'accounts'} {refreshing} onRefresh={refresh}>
    <span class="eg-btn primary" onclick={() => cid && myUserWizard.show(cid, system)} onkeydown={(e) => e.key === 'Enter' && cid && myUserWizard.show(cid, system)} role="button" tabindex="0" title="Create a user account"><Icon name="plus" size={12} />New account</span>
  </ManagerHeader>

  <!-- Model explainer — MySQL/MariaDB identify an account by name + host. -->
  <div class="um-callout">
    <Icon name="info" size={15} />
    <span>An account is a <b>name + host</b> pair (e.g. <span class="mono" style="color:var(--text)">'app'@'%'</span>) — the host limits where it can connect from. Privileges apply to the <b>whole server</b> (*.*), a <b>database</b> or a <b>table</b>; roles bundle privileges (MySQL 8+ / MariaDB).</span>
  </div>

  <div class="um-body" style="margin-top:var(--px-12);border-top:var(--px-1) solid var(--border)">
    <!-- Account list -->
    <div class="um-list">
      <div class="um-list-search">
        <input class="um-input" style="width:100%" placeholder="Search accounts" bind:value={listFilter} aria-label="Search accounts" spellcheck="false" />
      </div>
      <div class="um-list-scroll" role="listbox" tabindex="-1" aria-label="Accounts">
        {#if error}
          <div class="um-empty" style="color:var(--danger-solid)">{error}</div>
        {:else if loading && !accounts.length}
          <div class="um-empty">Loading accounts…</div>
        {:else if !shownAccounts.length}
          <div class="um-empty">{accounts.length ? 'No account matches your search.' : 'No accounts yet.'}</div>
        {:else}
          {#each shownAccounts as a (keyOf(a))}
            {@const k = keyOf(a)}
            {@const sel = selectedKey === k}
            <ContextMenu.Root>
              <ContextMenu.Trigger>
                <div class="um-row" onclick={() => (selectedKey = k)} onkeydown={(e) => e.key === 'Enter' && (selectedKey = k)} role="option" tabindex="0" aria-selected={sel}>
                  <Avatar name={String(a.user)} group={isRole(a)} size={28} />
                  <span class="um-row-text">
                    <span class="um-row-name">{a.user}{#if !isRole(a)}<span style="color:var(--muted);font-weight:400">@{a.host}</span>{/if}</span>
                    <span class="um-row-sub">{isRole(a) ? 'Role' : hostLabel(String(a.host))}</span>
                  </span>
                  {#if boolY(a.account_locked)}<span class="um-badge danger">Locked</span>{/if}
                  <span class="um-row-act" onclick={(e) => { e.stopPropagation(); dropTarget = { user: String(a.user), host: hostOf(a) } }} onkeydown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); dropTarget = { user: String(a.user), host: hostOf(a) } } }} role="button" tabindex="0" title={isRole(a) ? 'Drop role' : 'Drop account'} aria-label="Drop {isRole(a) ? 'role' : 'account'} {k}"><Icon name="trash" size={13} /></span>
                </div>
              </ContextMenu.Trigger>
              <ContextMenu.Content>
                <ContextMenu.Item onclick={() => (selectedKey = k)}>Select</ContextMenu.Item>
                <ContextMenu.Item onclick={() => (dropTarget = { user: String(a.user), host: hostOf(a) })}>Drop {isRole(a) ? 'role' : 'account'}…</ContextMenu.Item>
              </ContextMenu.Content>
            </ContextMenu.Root>
          {/each}
        {/if}
      </div>
    </div>

    <!-- Detail -->
    <div class="um-detail">
      {#if selectedAcct}
        <PrincipalHeader
          name={selectedKey}
          group={isRole(selectedAcct)}
          subtitle={isRole(selectedAcct) ? 'Role — bundles privileges for other accounts' : `Database account · ${hostLabel(selHost ?? '')}`}
          badges={[
            ...(boolY(selectedAcct.account_locked) ? [{ label: 'Locked', tone: 'danger' as const }] : []),
            ...(boolY(selectedAcct.password_expired) ? [{ label: 'Password expired', tone: 'warn' as const }] : []),
            ...(isRole(selectedAcct) ? [{ label: 'Role', tone: 'info' as const }] : []),
          ]}
        >
          {#snippet actions()}
            <span class="eg-btn" onclick={openGrantWizard} onkeydown={(e) => e.key === 'Enter' && openGrantWizard()} role="button" tabindex="0"><Icon name="key" size={12} />Grant access…</span>
            <span class="eg-btn um-ghost-danger" onclick={() => (dropTarget = { user: selUser, host: selHost })} onkeydown={(e) => e.key === 'Enter' && (dropTarget = { user: selUser, host: selHost })} role="button" tabindex="0"><Icon name="trash" size={12} />Drop {isRole(selectedAcct) ? 'role' : 'account'}…</span>
          {/snippet}
        </PrincipalHeader>
        <div class="um-tabs" role="tablist">
          {#each [['general', 'General'], ['admin', 'Administrative'], ['privileges', 'Schema Privileges'], ['access', 'Access'], ['roles', 'Roles'], ['showgrants', 'SHOW GRANTS']] as [k, label] (k)}
            <span onclick={() => (detailTab = k as typeof detailTab)} onkeydown={(e) => e.key === 'Enter' && (detailTab = k as typeof detailTab)} role="tab" tabindex="0" aria-selected={detailTab === k} class="um-tab">{label}</span>
          {/each}
        </div>
        <div class="um-detail-scroll">
          {#if detailTab === 'general'}
            <!-- Account details card -->
            <div class="um-card">
              <div class="um-card-title">{isRole(selectedAcct) ? 'Role' : 'Account'}</div>
              <dl class="um-kv">
                {#each isRole(selectedAcct) ? [['Role', selUser, true]] : [['User', selUser, true], ['Host', `${selHost} — ${hostLabel(selHost ?? '')}`, true], ['Authentication', selectedAcct.plugin, true], ['Status', boolY(selectedAcct.account_locked) ? 'Locked — cannot sign in' : selectedAcct.account_locked == null ? 'Unknown — the server does not report the lock state to this login' : 'Active', false], ['Password', boolY(selectedAcct.password_expired) ? 'Expired — must be changed at next sign-in' : 'Valid', false]] as [label, val, mono] (label)}
                  <dt>{label}</dt><dd class:mono>{val ?? '—'}</dd>
                {/each}
              </dl>
            </div>
            <!-- Password & lock card (a role cannot sign in) -->
            {#if !isRole(selectedAcct)}
            <div class="um-card">
              <div class="um-card-title">Password &amp; lock</div>
              <div style="display:flex;gap:var(--px-6);align-items:flex-end;margin-bottom:var(--px-10)">
                <label class="um-field" title="Set a new password for this account (ALTER USER … IDENTIFIED BY …).">Change password
                  <input type="password" bind:value={newPassword} class="um-input" style="width:var(--px-220)" autocomplete="new-password" placeholder="New password" />
                </label>
                <span class="eg-btn" onclick={queuePassword} onkeydown={(e) => e.key === 'Enter' && queuePassword()} role="button" tabindex="0" aria-disabled={!newPassword} style="cursor:{newPassword ? 'pointer' : 'not-allowed'};opacity:{newPassword ? 1 : 0.5}">Change password</span>
              </div>
              <div style="display:flex;gap:var(--px-8)">
                {#if boolY(selectedAcct.account_locked)}
                  <span class="eg-btn" onclick={() => queueLock(false)} onkeydown={(e) => e.key === 'Enter' && queueLock(false)} role="button" tabindex="0" title="Allow this account to sign in again (ALTER USER … ACCOUNT UNLOCK).">Unlock account</span>
                {:else}
                  <span class="eg-btn" onclick={() => queueLock(true)} onkeydown={(e) => e.key === 'Enter' && queueLock(true)} role="button" tabindex="0" title="Prevent this account from signing in (ALTER USER … ACCOUNT LOCK).">Lock account</span>
                {/if}
              </div>
            </div>
            {/if}
          {:else if detailTab === 'admin'}
            <div class="um-card-desc">Global (administrative) privileges — granted ON *.* (whole server). Click to grant/revoke.</div>
            <div style="display:flex;flex-wrap:wrap;gap:var(--px-8) var(--px-14)">
              {#each GLOBAL_PRIVS as p (p)}
                <label class="um-checkline">
                  <input class="um-check" type="checkbox" checked={directOf(selGrantee, null, p) !== 'none'} onchange={(e) => onCell(null, p, (e.currentTarget as HTMLInputElement).checked ? 'none' : 'direct')} /> {p}
                </label>
              {/each}
            </div>
          {:else if detailTab === 'access'}
            <!-- Access overview: what this account can access, server-wide -->
            <div style="font-size:var(--px-12);color:var(--text2);margin-bottom:var(--px-10)">What <span class="mono" style="color:var(--text);font-weight:600">{selLit}</span> can access — global, then per database (with granted roles folded in).</div>
            <!-- Global (*.*) -->
            <div style="border:var(--px-1) solid var(--border);border-radius:var(--px-7);overflow:hidden;margin-bottom:var(--px-10)">
              <div style="padding:var(--px-6) var(--px-10);background:var(--panel);border-bottom:var(--px-1) solid var(--border);font-size:var(--px-12_5);font-weight:700;color:var(--text)">Global — <span class="mono">*.*</span> (whole server)</div>
              <div style="padding:var(--px-6) var(--px-10);display:flex;gap:var(--px-4);flex-wrap:wrap">
                {#if globalAccess.privs.length}
                  {#each globalAccess.privs as p (p)}<span class="um-chip role">{p}</span>{/each}
                  {#if globalAccess.inherited}<span class="um-badge muted">inherited</span>{/if}
                {:else}
                  <span style="font-size:var(--px-11);color:var(--muted)">— no global privileges</span>
                {/if}
              </div>
            </div>
            <!-- Per database -->
            {#if dbAccess.length}
              <div style="display:flex;flex-direction:column;gap:var(--px-8)">
                {#each dbAccess as d (d.db)}
                  <div style="border:var(--px-1) solid var(--border);border-radius:var(--px-7);overflow:hidden">
                    <div style="display:flex;align-items:center;gap:var(--px-6);padding:var(--px-6) var(--px-10);background:var(--panel);border-bottom:var(--px-1) solid var(--border)">
                      <span class="mono" style="font-size:var(--px-12_5);font-weight:700;color:var(--text)">{d.db}</span>
                      {#if d.inherited}<span class="um-badge muted">inherited</span>{/if}
                    </div>
                    <div style="padding:var(--px-6) var(--px-10);display:flex;gap:var(--px-4);flex-wrap:wrap">
                      {#each d.schemaPrivs as p (p)}<span class="um-chip role">{p}</span>{/each}
                      {#each d.tablePrivs as tp (tp.priv)}<span class="um-chip grant">{tp.priv} ×{tp.n}</span>{/each}
                      {#if !d.schemaPrivs.length && !d.tablePrivs.length}<span style="font-size:var(--px-11);color:var(--muted)">—</span>{/if}
                    </div>
                  </div>
                {/each}
              </div>
            {:else}
              <div class="um-field-hint">No database-level privileges (see Global above, or SHOW GRANTS).</div>
            {/if}
            <div class="um-field-hint" style="margin-top:var(--px-10)">Database privileges are ON <span class="mono">db.*</span>; a table count (e.g. SELECT ×5) means the privilege is granted on 5 specific tables in that database.</div>
          {:else if detailTab === 'showgrants'}
            <div style="display:flex;align-items:center;gap:var(--px-8);margin-bottom:var(--px-8)">
              <span style="font-size:var(--px-11);color:var(--muted)">Raw output of SHOW GRANTS FOR {selLit} (source of truth).</span>
              <span class="eg-btn" onclick={loadShowGrants} onkeydown={(e) => e.key === 'Enter' && loadShowGrants()} role="button" tabindex="0">Load</span>
            </div>
            <pre class="selectable mono" style="background:var(--panel);border:var(--px-1) solid var(--border);border-radius:var(--px-6);padding:var(--px-10);font-size:var(--px-11_5);white-space:pre-wrap;color:var(--text2)">{showGrants || '-- click Load'}</pre>
          {:else if detailTab === 'privileges'}
            <div style="display:flex;align-items:center;gap:var(--px-10);margin-bottom:var(--px-10);flex-wrap:wrap">
              <span class="cfm-btn primary" onclick={openGrantWizard} onkeydown={(e) => e.key === 'Enter' && openGrantWizard()} role="button" tabindex="0"><Icon name="plus" size={12} />Grant access…</span>
              <span style="font-size:var(--px-11);color:var(--muted)">Pick a database and an access level (Read-only / Read-Write / Full).</span>
            </div>
            <div class="um-disclosure" onclick={() => (showMatrix = !showMatrix)} onkeydown={(e) => e.key === 'Enter' && (showMatrix = !showMatrix)} role="button" tabindex="0" aria-expanded={showMatrix}><Chevron open={showMatrix} />Advanced — permission matrix</div>
            {#if showMatrix}
            <PrivilegeGrid
              columns={MYSQL_GRID_COLUMNS}
              scopes={gridScopes}
              cellState={(v, p) => cellState(scopeDb(v), p)}
              cellTip={(v, p) => cellTip(scopeDb(v), p)}
              onCell={(v, p, st) => onCell(scopeDb(v), p, st)}
              presets={gridPresets}
              onPreset={(v, kind) => applyPreset(scopeDb(v), kind as PresetKind)}
            />
            {/if}
          {:else}
            <!-- Roles -->
            <div class="um-card">
            <div class="um-card-title">Roles</div>
            <div class="um-section-title" style="margin-top:0">Granted roles</div>
            {#if grantedRoles.length}
              {#each grantedRoles as r (r)}
                <div style="display:flex;align-items:center;gap:var(--px-8);font-size:var(--px-12);padding:var(--px-2) 0">
                  <span class="mono">{r}</span>
                  <span onclick={() => queueRevokeRole(r)} onkeydown={(e) => e.key === 'Enter' && queueRevokeRole(r)} role="button" tabindex="0" class="um-link danger" style="font-size:var(--px-12)">Remove</span>
                </div>
              {/each}
            {:else}
              <div class="um-field-hint">No roles granted.</div>
            {/if}
            <div style="display:flex;gap:var(--px-6);align-items:center;margin-top:var(--px-10);flex-wrap:wrap">
              <select bind:value={grantRoleName} class="um-select mono">
                <option value="">— grant role —</option>
                {#each [...new Set(roleCandidates)].filter((r) => r !== selUser) as r (r)}<option value={r}>{r}</option>{/each}
              </select>
              <label class="um-checkline"><input class="um-check" type="checkbox" bind:checked={grantAdmin} /> admin</label>
              <span class="eg-btn" onclick={queueGrantRole} onkeydown={(e) => e.key === 'Enter' && queueGrantRole()} role="button" tabindex="0" aria-disabled={!grantRoleName} style="cursor:{grantRoleName ? 'pointer' : 'not-allowed'};opacity:{grantRoleName ? 1 : 0.5}">Grant</span>
            </div>
            {#if grantedRoles.length}
              <div style="display:flex;gap:var(--px-6);align-items:center;margin-top:var(--px-8)">
                <span style="font-size:var(--px-11_5);color:var(--text2)">Default role:</span>
                {#each grantedRoles as r (r)}<span class="eg-btn" onclick={() => queueDefaultRole(r)} onkeydown={(e) => e.key === 'Enter' && queueDefaultRole(r)} role="button" tabindex="0">{r}</span>{/each}
              </div>
            {/if}
            </div>
          {/if}
        </div>
      {:else if !loading}
        <div class="um-empty" style="margin:auto"><div style="display:inline-flex;color:var(--muted);margin-bottom:var(--px-8)"><Icon name="users" size={28} /></div><div style="font-size:var(--px-13);font-weight:600;color:var(--text)">Select an account</div><div>Pick one on the left to see and change its access.</div></div>
      {/if}

      {#if pending.length}
        <PendingBar count={pending.length} sql={pending.join('\n')} language={editorLanguageId(system)} {executing} onExecute={execute} onDiscard={discard} />
      {/if}
    </div>
  </div>
</div>

{#if dropTarget}
  <DropConfirm name={nameOf(dropTarget.user, dropTarget.host)} kind={dropTarget.host === null ? 'role' : 'account'} busy={dropping} oncancel={() => (dropTarget = null)} onconfirm={doDrop} />
{/if}
