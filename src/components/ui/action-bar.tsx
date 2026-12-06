'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from 'react'
import { Popover, PopoverContent, PopoverTrigger } from './popover'

/**
 * The form the search box and every filter control belong to.
 *
 * A constant rather than a useId: the filter fields are rendered by the
 * SERVER component that uses this bar, and a callback handing them a
 * generated id cannot cross that boundary. One action bar per screen, so a
 * fixed id collides with nothing.
 */
export const ACTION_BAR_FORM_ID = 'action-bar-form'

/**
 * How to spell the shortcut on this machine.
 *
 * Read through useSyncExternalStore rather than set from an effect: the
 * server cannot know the platform, so it renders the Mac spelling and the
 * first client read corrects it before anything is painted. The subscribe
 * function never fires -- the platform does not change mid-session.
 */
const NO_OP_SUBSCRIBE = () => () => {}

function useShortcutHint(): string {
  return useSyncExternalStore(
    NO_OP_SUBSCRIBE,
    () => (/Mac|iPhone|iPad/.test(navigator.platform) ? '\u2318K' : 'Ctrl K'),
    () => '\u2318K',
  )
}

/**
 * The strip a list screen is searched and filtered from.
 *
 * It lives INSIDE the list's own card, above the column headers, rather than
 * as a second bar under the page header: it belongs to the catalogue, not to
 * the chrome, and two stacked full-width bars read as two page headers that
 * failed to agree.
 *
 * It is a single GET form. The filter controls live in a popover, which
 * Radix renders in a portal at the end of <body> -- outside this form -- so
 * they join it through `form={ACTION_BAR_FORM_ID}` rather than by nesting.
 * Submitting navigates, which is what puts the whole query in the URL:
 * linkable, bookmarkable, and working before any JavaScript has loaded.
 */
export function ActionBar({
  action,
  searchName = 'q',
  searchValue,
  searchLabel,
  searchPlaceholder,
  hidden,
  filters,
  filterCount = 0,
  onClearFilters,
  chips,
  children,
}: {
  /** Where the form submits, i.e. the screen itself. */
  action: string
  searchName?: string
  searchValue: string
  searchLabel: string
  searchPlaceholder: string
  /** Query values to carry through the submit, e.g. the page size. */
  hidden?: Record<string, string>
  /** The filter controls. Each needs `form={ACTION_BAR_FORM_ID}`. */
  filters?: ReactNode
  /** How many filters are on, for the badge. */
  filterCount?: number
  /** Where "Quitar filtros" goes. Omitted when nothing is filtered. */
  onClearFilters?: string
  /** One removable chip per filter in force. */
  chips?: ReactNode
  /** Screen actions, right-aligned. */
  children?: ReactNode
}) {
  const formId = ACTION_BAR_FORM_ID
  const router = useRouter()
  const searchParams = useSearchParams()
  const [term, setTerm] = useState(searchValue)
  const [searching, startNavigation] = useTransition()
  const typed = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const shortcutHint = useShortcutHint()

  /**
   * Searching as you type, a second after you stop.
   *
   * The delay is what makes this a search rather than a request per
   * keystroke: 'gresite' would otherwise be seven round trips, six of them
   * for prefixes nobody wanted. Enter still works -- it submits the form,
   * which carries the filters with it -- and so does the screen with no
   * JavaScript at all.
   *
   * `typed` keeps the timer from firing on first render, when `term` simply
   * mirrors what the URL already says.
   */
  useEffect(() => {
    if (!typed.current) return

    /*
     * Nothing to do when the URL already says what the box says.
     *
     * This effect re-runs on every searchParams change, so the navigation it
     * performs re-arms its own timer and, 800 ms later, pushes the same
     * address a second time. On its own that is only a wasted render -- but a
     * row link clicked inside that window is overtaken by the second push and
     * the browser lands back on the list, which is what
     * tests/e2e/quotes.spec.ts saw when it clicked a client straight after
     * searching for them.
     */
    if (term.trim() === (searchParams.get(searchName) ?? '')) return

    const timer = setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString())
      if (term.trim()) params.set(searchName, term.trim())
      else params.delete(searchName)
      // A new search is a new result set, so it starts at its first page.
      params.delete('page')
      const query = params.toString()
      startNavigation(() => router.push(query ? `${action}?${query}` : action))
    }, 800)
    return () => clearTimeout(timer)
  }, [term, action, searchName, searchParams, router])

  /**
   * Cmd+K, or Ctrl+K away from a Mac: the shortcut every tool with a search
   * box uses. A bare key would be caught mid-word -- a slash is a character
   * people type into a concept name -- so it takes a modifier.
   */
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey)) return
      event.preventDefault()
      input.current?.focus()
      input.current?.select()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  function clearSearch() {
    typed.current = true
    setTerm('')
    input.current?.focus()
  }

  return (
    <div className="flex flex-col gap-3 border-b border-line bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <form id={formId} action={action} className="flex min-w-0 flex-1 items-center sm:flex-none">
          {Object.entries(hidden ?? {}).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}

          <div className="flex h-9 w-full items-center gap-2 rounded-lg border border-line bg-canvas pr-1.5 pl-3 transition-colors focus-within:border-accent focus-within:bg-surface focus-within:ring-2 focus-within:ring-accent-soft sm:w-96">
            {searching ? (
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                className="shrink-0 animate-spin text-muted"
                aria-hidden="true"
              >
                <path d="M8 1.8a6.2 6.2 0 1 0 6.2 6.2" />
              </svg>
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                className="shrink-0 text-muted"
                aria-hidden="true"
              >
                <circle cx="7.2" cy="7.2" r="4.4" />
                <path d="m10.6 10.6 2.8 2.8" />
              </svg>
            )}

            <input
              ref={input}
              type="search"
              name={searchName}
              // The name is on the input, not on a wrapping <label>: the box
              // is a div now (it holds the icon, the clear button and the
              // shortcut hint), and a label that does not wrap its control
              // names nothing.
              aria-label={searchLabel}
              value={term}
              onChange={(event) => {
                typed.current = true
                setTerm(event.target.value)
              }}
              placeholder={searchPlaceholder}
              // The browser's own clear button would sit beside ours.
              className="w-full min-w-0 bg-transparent text-sm text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
            />

            {term ? (
              <button
                type="button"
                onClick={clearSearch}
                aria-label="Limpiar la búsqueda"
                className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-sunk hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="m4 4 8 8M12 4l-8 8" />
                </svg>
              </button>
            ) : (
              <kbd className="mr-0.5 hidden h-5 shrink-0 items-center rounded border border-line bg-surface px-1.5 font-sans text-2xs whitespace-nowrap text-muted sm:flex">
                {shortcutHint}
              </kbd>
            )}
          </div>

          <button type="submit" className="sr-only">
            Buscar
          </button>
        </form>

        {filters ? (
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={`flex h-9 items-center gap-2 rounded-lg border px-3.5 text-sm font-medium shadow-card transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  filterCount > 0
                    ? 'border-accent/40 bg-accent-soft text-accent'
                    : 'border-line bg-surface text-ink hover:bg-surface-hover'
                }`}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M2.4 3.6h11.2L9.4 8.4v4.2l-2.8 1.4V8.4Z" />
                </svg>
                Filtros
                {filterCount > 0 ? <span className="num text-xs">{filterCount}</span> : null}
              </button>
            </PopoverTrigger>

            <PopoverContent align="start" className="w-80 p-4">
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">Filtros</span>
                  {onClearFilters && filterCount > 0 ? (
                    <a
                      href={onClearFilters}
                      className="text-xs text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      Quitar todos
                    </a>
                  ) : null}
                </div>

                {filters}

                <button
                  type="submit"
                  form={formId}
                  className="flex h-9 items-center justify-center rounded-lg border border-primary bg-primary text-sm font-medium text-primary-ink transition-colors hover:border-primary-hover hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Aplicar filtros
                </button>
              </div>
            </PopoverContent>
          </Popover>
        ) : null}

        {children ? <div className="ml-auto flex items-center gap-2">{children}</div> : null}
      </div>

      {/*
        What is in force, spelled out and removable one at a time. A badge
        saying "3" tells you that something is hidden but not what, and the
        popover it came from has to be opened to find out.
      */}
      {chips ? <div className="flex flex-wrap items-center gap-2">{chips}</div> : null}
    </div>
  )
}

/** One filter in force, with the address that lifts it. */
export function FilterChip({ label, value, href }: { label: string; value: string; href: string }) {
  return (
    <span className="flex h-7 max-w-full items-center gap-1.5 rounded-md border border-line bg-surface-sunk pr-0.5 pl-2.5 text-xs text-ink">
      <span className="shrink-0 text-muted">{label}:</span>
      <span className="truncate">{value}</span>
      <a
        href={href}
        aria-label={`Quitar el filtro ${label}`}
        className="flex size-6 shrink-0 items-center justify-center rounded text-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="m4 4 8 8M12 4l-8 8" />
        </svg>
      </a>
    </span>
  )
}
