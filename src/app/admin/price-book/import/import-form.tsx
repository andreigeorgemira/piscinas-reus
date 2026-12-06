'use client'

import Link from 'next/link'
import { useActionState, useId } from 'react'
import { formatEuros } from '@/lib/price-book/decimal'
import { UNGROUPED_NAME } from '@/lib/price-book/queries'
import { UNIT_LABELS } from '@/lib/price-book/schema'
import { HEADER_BUTTON_CLASS, HEADER_PRIMARY_BUTTON_CLASS } from '../ui'
import { commitImport, previewImport } from './actions'
import { idleImportState, type ImportState } from './import-state'
import { plural } from '@/lib/plural'

const TEXTAREA_CLASS =
  'w-full rounded-lg border border-line bg-surface px-3 py-2.5 text-sm text-ink placeholder:text-faint transition-colors focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

const CELL_CLASS = 'border-b border-line-soft px-3 py-2 align-top'

const ACTION_LABELS = {
  create: 'Añade',
  update: 'Actualiza',
} as const

/** The preview's columns. Fixed widths, so a long code truncates in its own cell. */
const PREVIEW_COLUMNS: { label: string; width?: string; align?: 'right' }[] = [
  { label: 'Línea', width: 'w-16' },
  { label: 'Acción', width: 'w-24' },
  { label: 'Grupo', width: 'w-40' },
  { label: 'Código', width: 'w-28' },
  { label: 'Concepto' },
  { label: 'Unidad', width: 'w-24' },
  { label: 'Coste', width: 'w-28', align: 'right' },
  { label: 'Precio', width: 'w-28', align: 'right' },
]

const PLACEHOLDER = `concepto;unidad;coste;precio;grupo;codigo;descripcion
Vaso de gresite;m2;10,00;15,00;Revestimiento;REV-001;Revestimiento en gresite azul
Mano de obra;hora;12,00;18,00;Mano de obra;;`

/**
 * A plain client function, NOT a Server Function: it runs in the browser and
 * calls one of the two real Server Functions in ./actions (previewImport or
 * commitImport) according to a hidden `intent` field both forms below post.
 * The distinction is worth the words -- reading a client wrapper like this
 * one as a Server Function is what put a 'use server' directive in a client
 * module earlier in this phase, which breaks at runtime.
 *
 * One `useActionState` this way means one `state`/`pending` pair drives the
 * whole screen, rather than two independent hooks whose results would need
 * reconciling into a single rendered view.
 */
async function runImport(previous: ImportState, formData: FormData): Promise<ImportState> {
  if (formData.get('intent') === 'commit') {
    return commitImport(previous, formData)
  }
  return previewImport(previous, formData)
}

export function ImportForm({ priceBookId }: { priceBookId: string }) {
  const textareaId = useId()
  const [state, formAction, pending] = useActionState<ImportState, FormData>(
    runImport,
    idleImportState,
  )

  const showPreview = state.stage === 'preview' && state.rows.length > 0

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <form
        action={formAction}
        // React clears an uncontrolled form once a function action settles --
        // that would wipe the pasted text at the exact moment the preview
        // comes back, whether with a result or a refusal.
        onReset={(event) => event.preventDefault()}
        className="flex flex-col gap-5 rounded-xl border border-line bg-surface p-5 shadow-card md:p-6"
      >
        <input type="hidden" name="price_book_id" value={priceBookId} />
        <input type="hidden" name="intent" value="preview" />
        <p className="max-w-3xl text-sm leading-relaxed text-muted">
          La primera fila del archivo lleva los nombres de las columnas. Las columnas{' '}
          <strong className="font-medium text-ink-soft">concepto</strong>,{' '}
          <strong className="font-medium text-ink-soft">unidad</strong>,{' '}
          <strong className="font-medium text-ink-soft">coste</strong> y{' '}
          <strong className="font-medium text-ink-soft">precio</strong> son obligatorias;{' '}
          <strong className="font-medium text-ink-soft">grupo</strong>,{' '}
          <strong className="font-medium text-ink-soft">código</strong> y{' '}
          <strong className="font-medium text-ink-soft">descripción</strong> son opcionales. Un
          concepto con código actualiza el que ya exista con ese código; uno sin código
          siempre se añade como nuevo. Si el archivo no tiene columna descripción, la
          descripción ya guardada no se toca. Importar un concepto retirado no lo
          reactiva: hay que reactivarlo a mano desde el tarifario.
        </p>
        <div className="flex flex-col gap-2">
          <label htmlFor={textareaId} className="text-sm font-medium text-ink">
            Pega aquí el CSV, o el bloque de celdas copiado desde Excel
          </label>
          <textarea
            id={textareaId}
            name="text"
            rows={10}
            defaultValue={state.text}
            placeholder={PLACEHOLDER}
            // One record per line, never wrapped: the issues below count lines.
            className={`${TEXTAREA_CLASS} font-mono whitespace-pre`}
          />
        </div>
        {/*
          Primary until there is a preview; then Importar is the next step and
          this one steps back to a plain button, so the screen offers one.
        */}
        <button
          type="submit"
          disabled={pending}
          className={`${showPreview ? HEADER_BUTTON_CLASS : HEADER_PRIMARY_BUTTON_CLASS} self-start`}
        >
          {pending ? 'Comprobando…' : 'Comprobar'}
        </button>
      </form>

      {state.error ? (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      ) : null}

      {state.issues.length > 0 ? (
        <ul role="alert" className="list-inside list-disc space-y-1 text-sm text-danger">
          {state.issues.map((issue, index) => (
            <li key={index}>
              Línea {issue.line}: {issue.message}
            </li>
          ))}
        </ul>
      ) : null}

      {showPreview ? (
        <div className="flex flex-col gap-4">
          <div className="overflow-x-auto rounded-xl border border-line bg-surface shadow-card">
            <table className="w-full min-w-[44rem] table-fixed border-collapse text-sm">
              <caption className="sr-only">Previsualización de la importación</caption>
              <colgroup>
                {PREVIEW_COLUMNS.map((column) => (
                  <col key={column.label} className={column.width} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {PREVIEW_COLUMNS.map((column) => (
                    <th
                      key={column.label}
                      scope="col"
                      className={`border-b border-line px-3 py-2.5 text-xs font-medium whitespace-nowrap text-muted ${
                        column.align === 'right' ? 'text-right' : 'text-left'
                      }`}
                    >
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {state.rows.map((row) => (
                  <tr key={row.line} className="[&:last-child>td]:border-b-0">
                    <td className={`${CELL_CLASS} num text-muted`}>{row.line}</td>
                    <td className={`${CELL_CLASS} text-ink-soft`}>{ACTION_LABELS[row.action]}</td>
                    <td className={`${CELL_CLASS} truncate text-ink-soft`} title={row.groupName ?? UNGROUPED_NAME}>
                      {row.groupName ?? UNGROUPED_NAME}
                    </td>
                    <td className={`${CELL_CLASS} truncate font-mono text-xs text-muted`} title={row.code ?? undefined}>
                      {row.code ?? '—'}
                    </td>
                    <td className={`${CELL_CLASS} break-words text-ink`}>{row.name}</td>
                    <td className={`${CELL_CLASS} truncate text-muted`}>{UNIT_LABELS[row.unit]}</td>
                    <td className={`${CELL_CLASS} num text-right text-muted`}>
                      {formatEuros(row.unitCost)}
                    </td>
                    <td className={`${CELL_CLASS} num text-right font-medium text-ink`}>
                      {formatEuros(row.unitPrice)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form action={formAction}>
            <input type="hidden" name="intent" value="commit" />
            {/*
              The previewed text, on purpose: `state.text` is what the server
              parsed when Comprobar last ran, not what the textarea holds now
              (it is uncontrolled, so a later edit never reaches this field).
              That is what makes Importar write exactly the rows the table
              above shows. Do not "fix" this into reading the textarea --
              tests/e2e/price-book.spec.ts, 'commits what the preview showed,
              not what the textarea holds when Importar is pressed', edits the
              textarea after Comprobar and asserts the edit was not written.
            */}
            <input type="hidden" name="price_book_id" value={priceBookId} />
            <input type="hidden" name="text" value={state.text} />
            <button type="submit" disabled={pending} className={HEADER_PRIMARY_BUTTON_CLASS}>
              {pending ? 'Importando…' : `Importar ${plural(state.rows.length, 'concepto', 'conceptos')}`}
            </button>
          </form>
        </div>
      ) : null}

      {state.stage === 'done' ? (
        <div className="flex w-fit max-w-2xl flex-col gap-3 rounded-xl border border-line bg-surface p-5 shadow-card">
          {/*
            "updated" only counts rows that carried a code -- an upsert never
            says which half of those were new and which replaced an existing
            row, so this is worded as "created or updated", never as a
            precise update count.
          */}
          <p className="text-sm text-ink">
            {`Importación completada: ${plural(state.groupsCreated, 'grupo nuevo', 'grupos nuevos')}, ${plural(state.created, 'concepto nuevo sin código', 'conceptos nuevos sin código')}, ${plural(state.updated, 'concepto con código creado o actualizado', 'conceptos con código creados o actualizados')}.`}
          </p>
          <Link
            href={`/admin/price-books/${priceBookId}`}
            className="w-fit rounded-sm text-sm text-accent underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Ver el tarifario
          </Link>
        </div>
      ) : null}
    </div>
  )
}
