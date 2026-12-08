/* eslint-disable react-refresh/only-export-components */
import { TrendingDown, TrendingUp } from 'lucide-react'
import { Badge, cn } from '../ui'

export const PERIODS = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '180', label: '6 months' },
  { value: '365', label: '1 year' },
]

export const periodFrom = (params) => (PERIODS.some((p) => p.value === params.get('days')) ? params.get('days') : '90')

export const COMPONENTS = [
  { key: 'delivery', label: 'Delivery', help: 'Finished on or before the deadline' },
  { key: 'quality', label: 'Quality', help: 'Approved first time, plus manager ratings' },
  { key: 'output', label: 'Output', help: 'Work finished for the hours available, weighted by priority' },
  { key: 'accuracy', label: 'Estimates', help: 'How close logged hours were to the estimate' },
  { key: 'consistency', label: 'Consistency', help: 'Working days with hours logged' },
]

export const GRADE_META = {
  EXCELLENT: { label: 'Excellent', tone: 'green' },
  GOOD: { label: 'Good', tone: 'blue' },
  FAIR: { label: 'Fair', tone: 'amber' },
  NEEDS_ATTENTION: { label: 'Needs attention', tone: 'red' },
  NOT_ENOUGH_DATA: { label: 'Not enough data', tone: 'slate' },
}

export const CHART = {
  brand: '#039855',
  onTime: '#027a48',
  late: '#f59e0b',
  grid: '#f1f5f9',
  axis: '#e2e8f0',
  tick: { fontSize: 12, fill: '#64748b' },
  tooltip: { borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 },
}

export const show = (value, suffix = '') => (value === null || value === undefined ? '—' : `${value}${suffix}`)

export function GradeBadge({ grade }) {
  const meta = GRADE_META[grade]
  return <Badge tone={meta.tone}>{meta.label}</Badge>
}

/** Score change against the previous period of the same length. */
export function Change({ value, className }) {
  if (value === null || value === undefined) return <span className={cn('text-slate-400', className)}>—</span>
  const Icon = value < 0 ? TrendingDown : TrendingUp
  return (
    <span className={cn('inline-flex items-center gap-1 font-semibold tabular-nums', value < 0 ? 'text-red-600' : 'text-emerald-700', className)}>
      <Icon className="size-3.5" aria-hidden="true" />
      {value > 0 ? `+${value}` : value}
    </span>
  )
}
