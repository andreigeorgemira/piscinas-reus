'use client'

import { useState } from 'react'
import { BrandMark } from '@/components/ui/brand-mark'
import { Tooltip } from '@/components/ui/tooltip'
import { AdminNav } from './admin-nav'
import { SIDEBAR_COOKIE } from './sidebar-cookie'
import { UserMenu, type AdminUser } from './user-menu'

/**
 * The frame's left edge, in two widths.
 *
 * The choice is kept in a cookie rather than localStorage so the server
 * renders the sidebar at the width the person left it at: read from
 * localStorage, the first paint would always be the expanded one and every
 * navigation would start with a jump. The cookie is a display preference and
 * carries nothing about the account, so it is not `httpOnly` and does not
 * need to be.
 */
export function Sidebar({
  defaultCollapsed,
  user,
  tradeName,
  canManage,
}: {
  defaultCollapsed: boolean
  user: AdminUser
  /** The company's name from Ajustes: the sidebar is its panel, not the app's. */
  tradeName: string
  /** Whether this person may open Ajustes (admins and owners). */
  canManage: boolean
}) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed)

  function toggle() {
    const next = !collapsed
    setCollapsed(next)
    document.cookie = `${SIDEBAR_COOKIE}=${next ? 'collapsed' : 'expanded'}; path=/; max-age=31536000; samesite=lax`
  }

  return (
    <aside
      className={`relative hidden shrink-0 flex-col bg-shell text-shell-muted transition-[width] duration-150 md:flex ${
        collapsed ? 'w-16' : 'w-60'
      }`}
    >
      {/*
        The toggle rides the seam between the sidebar and the content panel:
        its centre sits on the panel's left edge, level with the middle of the
        page header (27px = 8px inset + 1px border + half of 56px, less half
        of the 20px button). Half of it hangs over the edge, which is what makes
        it read as a handle on the sidebar rather than as one more item
        inside it -- and it costs the nav no room when collapsed.
      */}
      <Tooltip label={collapsed ? 'Expandir menú' : 'Contraer menú'} side="right">
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}
          aria-expanded={!collapsed}
          className="absolute top-[27px] -right-2.5 z-20 flex size-5 items-center justify-center rounded-full border border-line bg-surface text-muted shadow-card transition-colors hover:border-faint hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <svg
            width="11"
            height="11"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={collapsed ? 'rotate-180' : ''}
          >
            <path d="M10 3.6 5.6 8l4.4 4.4" />
          </svg>
        </button>
      </Tooltip>

      <div
        className={`flex h-18 shrink-0 items-center ${collapsed ? 'justify-center px-0' : 'gap-2.5 px-5'}`}
      >
        <BrandMark name={tradeName} size="sm" />
        {collapsed ? null : (
          <span className="truncate text-base font-medium text-shell-ink">{tradeName}</span>
        )}
      </div>

      <AdminNav collapsed={collapsed} canManage={canManage} />

      <div className="mt-auto px-3 pb-3">
        <UserMenu user={user} collapsed={collapsed} />
      </div>
    </aside>
  )
}
