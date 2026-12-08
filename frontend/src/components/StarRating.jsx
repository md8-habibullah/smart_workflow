import { Star } from 'lucide-react'
import { cn } from './ui'

const STARS = [1, 2, 3, 4, 5]
const starClass = (on) => (on ? 'fill-amber-400 text-amber-500' : 'text-slate-300')

/** Read-only manager rating. */
export function Stars({ value, className }) {
  if (value === null || value === undefined) return <span className="text-slate-400">—</span>
  return (
    <span role="img" aria-label={`${value} out of 5`} title={`${value} out of 5`} className={cn('inline-flex gap-0.5 align-middle', className)}>
      {STARS.map((n) => (
        <Star key={n} aria-hidden="true" className={cn('size-3.5', starClass(n <= Math.round(value)))} />
      ))}
    </span>
  )
}

/** Native radio buttons, so arrow keys and screen readers work without extra code. */
export function StarInput({ value, onChange }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-slate-700">Rate the work (optional)</legend>
      <div className="flex items-center gap-1">
        {STARS.map((n) => (
          <label key={n} className="cursor-pointer rounded p-0.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-500">
            <input type="radio" name="rating" className="sr-only" checked={value === n} onChange={() => onChange(n)} aria-label={`${n} out of 5`} />
            <Star aria-hidden="true" className={cn('size-7', starClass(value !== null && n <= value))} />
          </label>
        ))}
        {value !== null && (
          <button type="button" onClick={() => onChange(null)} className="ml-2 text-xs font-medium text-slate-500 hover:text-slate-800">
            Clear
          </button>
        )}
      </div>
    </fieldset>
  )
}
