import { BrandMark } from '@/components/ui/brand-mark'

/**
 * What the product makes, drawn as the thing itself: a signed quote on paper.
 *
 * It stands on the sign-in screen in place of a slogan, so the first thing
 * staff see is the result of the work rather than a description of it. The
 * app quotes for any trade, so the lines are ones every trade bills -- labour,
 * materials, travel -- and the arithmetic holds: a sheet whose sums do not add
 * up would be the one detail someone who writes quotes notices. Decorative
 * only: the page marks it aria-hidden. The letterhead is a made-up business,
 * because the sign-in screen belongs to no company in particular.
 */
const SAMPLE_COMPANY = 'Vidal e Hijos'
const LINES = [
  { name: 'Mano de obra', qty: '24 h', amount: '840,00 €' },
  { name: 'Materiales', qty: '1 lote', amount: '1.250,00 €' },
  { name: 'Instalación', qty: '1 ud.', amount: '390,00 €' },
  { name: 'Desplazamiento', qty: '3 ud.', amount: '120,00 €' },
  { name: 'Revisión final', qty: '1 ud.', amount: '95,00 €' },
] as const

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-center ${strong ? 'text-base font-medium text-ink' : 'text-sm text-ink-soft'}`}>
      <span>{label}</span>
      <span className="leader" />
      <span className="num">{value}</span>
    </div>
  )
}

export function QuoteSheet() {
  return (
    <div className="flex w-full max-w-[460px] flex-col gap-5 rounded-lg border border-line bg-surface p-8 shadow-paper">
      <div className="flex items-start justify-between gap-4">
        <span className="flex items-center gap-2.5">
          <BrandMark name={SAMPLE_COMPANY} size="sm" />
          <span className="text-sm font-medium text-ink">{SAMPLE_COMPANY}</span>
        </span>
        <span className="flex flex-col items-end">
          <span className="text-xs text-muted">Presupuesto</span>
          <span className="num text-sm text-ink">P-2026-0042</span>
        </span>
      </div>

      <div className="flex flex-col gap-0.5 border-y border-line-soft py-4">
        <span className="display text-xl text-ink">Instalación y puesta en marcha</span>
        <span className="text-sm text-muted">Familia Pons Vila · Cambrils</span>
      </div>

      <div className="flex flex-col gap-2">
        {LINES.map((line) => (
          <div key={line.name} className="flex items-center text-sm">
            <span className="text-ink">{line.name}</span>
            <span className="num pl-2 text-xs text-muted">{line.qty}</span>
            <span className="leader" />
            <span className="num text-ink">{line.amount}</span>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-1.5 border-t border-ink/80 pt-4">
        <Row label="Base imponible" value="2.695,00 €" />
        <Row label="IVA 21 %" value="565,95 €" />
        <Row label="Total" value="3.260,95 €" strong />
      </div>

      <div className="flex items-end justify-between gap-6 pt-2">
        <div className="flex flex-col gap-1">
          {/* A signature drawn with a finger: one stroke in the accent, the ink of the product. */}
          <svg width="156" height="52" viewBox="0 0 156 52" fill="none" className="text-accent">
            <path
              d="M6 34c6-10 12-24 16-26 3-2 2 10-1 22-3 11-9 17-12 12-2-4 6-9 14-10 9-1 13 4 15-2 2-5 6-9 9-6 3 3-2 10-6 10-4 0 0-8 6-9 6-1 6 7 10 6 4-1 6-8 9-8s1 7 4 8c4 1 7-7 11-7 3 0 1 6 4 6 5 0 7-5 11-5 3 0 2 4 5 4 6 0 14-6 22-8"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="border-t border-line pt-1.5 text-xs text-muted">Jordi Pons · firmado desde el móvil</span>
        </div>
        <span className="num pb-0.5 text-xs text-muted">14/03/2026</span>
      </div>
    </div>
  )
}
