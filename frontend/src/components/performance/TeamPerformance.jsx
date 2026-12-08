import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { CartesianGrid, LabelList, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, Gauge, Star, Timer } from 'lucide-react'
import { Avatar, Card, CardHeader, EmptyState, StatCard, Tabs, cn } from '../ui'
import { WorkloadBadge } from '../badges'
import { CHART, COMPONENTS, Change, GRADE_META, GradeBadge, show } from './shared'

const profile = (id, days) => `/app/employees/${id}?tab=performance&days=${days}`
const needsAttention = (r) => r.grade === 'NEEDS_ATTENTION' || r.flags.some((f) => f.severity === 'HIGH')
const worthALook = (r) => !needsAttention(r) && r.flags.some((f) => f.severity === 'MEDIUM')

export default function TeamPerformance({ data }) {
  const { summary, employees, period, weights } = data
  const watch = [...employees.filter(needsAttention), ...employees.filter(worthALook)]

  if (!employees.length) return <Card><EmptyState title="No employees here" description="Choose another department." /></Card>

  return (
    <div className="space-y-6">
      {summary.scored === 0 && (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Nobody has 3 completed tasks in the last {period.days} days, so there are no scores yet. Choose a longer period.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Team score" value={show(summary.averageScore)} icon={Gauge} hint={`${summary.scored} of ${summary.employees} people scored`} />
        <StatCard label="Delivered on time" value={show(summary.onTimeRate, '%')} icon={Timer} tone="blue" hint={`${show(summary.firstPassRate, '%')} approved first time`} />
        <StatCard label="Manager rating" value={show(summary.averageRating)} icon={Star} tone="amber" hint="Average out of 5" />
        <StatCard label="Need attention" value={summary.needsAttention} icon={AlertTriangle} tone={summary.needsAttention ? 'red' : 'green'} hint={`${summary.overloaded} overloaded`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader title="Needs attention" description="With the reasons behind it" />
          {watch.length === 0 ? (
            <EmptyState icon={CheckCircle2} title="Nobody needs attention" className="py-8" />
          ) : (
            <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto scroll-thin">
              {watch.map((r) => (
                <li key={r.employeeId} className="py-3 first:pt-0">
                  <Link to={profile(r.employeeId, period.days)} className="flex items-center gap-2.5 text-sm font-semibold text-slate-900 hover:text-brand-700">
                    <Avatar name={r.fullName} src={r.avatarUrl} size="xs" />
                    {r.fullName}
                    <span className={cn('ml-auto text-xs font-medium', needsAttention(r) ? 'text-red-600' : 'text-amber-700')}>
                      {needsAttention(r) ? 'Act now' : 'Worth a look'}
                    </span>
                  </Link>
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-12 text-xs text-slate-600">
                    {r.flags.filter((f) => f.severity !== 'LOW').map((f) => (
                      <li key={f.code}>{f.message}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader title="Performance against workload" description="Who to recognise, protect, coach or relieve. Select a dot to open the person." />
          <Matrix employees={employees} days={period.days} />
        </Card>
      </div>

      <Ranking employees={employees} days={period.days} gradeCounts={summary.gradeCounts} />

      <details className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600 shadow-sm">
        <summary className="cursor-pointer font-semibold text-slate-900">How the score works</summary>
        <ul className="mt-3 space-y-1.5">
          {COMPONENTS.map((c) => (
            <li key={c.key}>
              <span className="font-medium text-slate-800">{c.label} {Math.round(weights[c.key] * 100)}%:</span> {c.help}.
            </li>
          ))}
        </ul>
        <p className="mt-3">
          A score needs at least 3 completed tasks in the period. 85 and above is Excellent, 70 is Good, 55 is Fair, and below that needs attention.
          The score supports a manager&apos;s judgement and does not replace it. It never changes who is allocated a task.
        </p>
      </details>
    </div>
  )
}

function Matrix({ employees, days }) {
  const navigate = useNavigate()
  const points = employees
    .filter((r) => r.score !== null)
    .map((r) => ({ id: r.employeeId, name: r.fullName.split(' ')[0], fullName: r.fullName, x: r.metrics.workloadPercentage, y: r.score }))
  if (!points.length) return <EmptyState title="No scores to plot" className="py-8" />

  const maxX = Math.ceil(Math.max(125, ...points.map((p) => p.x + 20)) / 25) * 25
  const xTicks = Array.from({ length: maxX / 25 + 1 }, (_, i) => i * 25)
  const minY = Math.max(0, Math.min(40, ...points.map((p) => Math.floor(p.y / 10) * 10 - 10)))
  const zone = (value, position) => ({ value, position, fontSize: 11, fill: '#64748b' })

  return (
    <ResponsiveContainer width="100%" height={320}>
      <ScatterChart margin={{ top: 8, right: 8, bottom: 18, left: 0 }}>
        <CartesianGrid stroke={CHART.grid} />
        <XAxis type="number" dataKey="x" domain={[0, maxX]} ticks={xTicks} unit="%" padding={{ left: 16 }} tick={CHART.tick} tickLine={false} axisLine={{ stroke: CHART.axis }}
          label={{ value: 'Workload', position: 'insideBottom', offset: -12, fontSize: 12, fill: '#64748b' }} />
        <YAxis type="number" dataKey="y" domain={[minY, 100]} width={34} tick={CHART.tick} tickLine={false} axisLine={false} />
        <ReferenceArea x1={0} x2={100} y1={70} y2={100} fill="transparent" label={zone('Strong, has room', 'insideTopLeft')} />
        <ReferenceArea x1={100} x2={maxX} y1={70} y2={100} fill="transparent" label={zone('Burnout risk', 'insideTopRight')} />
        <ReferenceArea x1={0} x2={100} y1={minY} y2={70} fill="transparent" label={zone('Needs coaching', 'insideBottomLeft')} />
        <ReferenceArea x1={100} x2={maxX} y1={minY} y2={70} fill="transparent" label={zone('Move work away', 'insideBottomRight')} />
        <ReferenceLine x={100} stroke="#94a3b8" strokeDasharray="4 4" />
        <ReferenceLine y={70} stroke="#94a3b8" strokeDasharray="4 4" />
        <Tooltip cursor={false} content={<PointTooltip />} />
        <Scatter data={points} fill={CHART.brand} stroke="#fff" strokeWidth={2} className="cursor-pointer" isAnimationActive={false} onClick={(p) => navigate(profile(p.id ?? p.payload.id, days))}>
          {points.length <= 15 && <LabelList dataKey="name" position="right" fontSize={12} fill="#334155" />}
        </Scatter>
      </ScatterChart>
    </ResponsiveContainer>
  )
}

function PointTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-sm">
      <p className="font-semibold text-slate-900">{p.fullName}</p>
      <p className="text-slate-600">Score {p.y}, workload {p.x}%</p>
    </div>
  )
}

const SORTS = {
  rank: (r) => r.rank,
  name: (r) => r.fullName,
  score: (r) => r.score,
  workload: (r) => r.metrics.workloadPercentage,
  ...Object.fromEntries(COMPONENTS.map((c) => [c.key, (r) => r.components[c.key]])),
}

/** Missing values always sort last, whichever direction is chosen. */
const sortRows = (rows, { key, dir }) =>
  [...rows].sort((a, b) => {
    const [x, y] = [SORTS[key](a), SORTS[key](b)]
    if (x === null || y === null) return (x === null) - (y === null)
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir
  })

function Ranking({ employees, days, gradeCounts }) {
  const [grade, setGrade] = useState('ALL')
  const [sort, setSort] = useState({ key: 'rank', dir: 1 })
  const active = grade !== 'ALL' && !gradeCounts[grade] ? 'ALL' : grade
  const rows = sortRows(active === 'ALL' ? employees : employees.filter((r) => r.grade === active), sort)
  const tabs = [
    { value: 'ALL', label: 'Everyone', count: employees.length },
    ...Object.entries(GRADE_META).filter(([key]) => gradeCounts[key]).map(([value, meta]) => ({ value, label: meta.label, count: gradeCounts[value] })),
  ]

  const header = (key, label, title) => {
    const on = sort.key === key
    const Arrow = sort.dir === 1 ? ArrowUp : ArrowDown
    return (
      <th key={key} aria-sort={on ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
        <button
          type="button"
          title={title}
          onClick={() => setSort({ key, dir: on ? -sort.dir : key === 'name' || key === 'rank' ? 1 : -1 })}
          className="inline-flex items-center gap-1 font-[inherit] text-inherit uppercase hover:text-slate-900"
        >
          {label}
          {on && <Arrow className="size-3" aria-hidden="true" />}
        </button>
      </th>
    )
  }

  return (
    <Card padded={false} className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5">
        <h3 className="text-base font-semibold text-slate-900">Ranking</h3>
        <Tabs tabs={tabs} value={active} onChange={setGrade} />
      </div>
      <div className="overflow-x-auto">
        <table className="table-base [&_td]:px-3 [&_th]:px-3">
          <thead>
            <tr>
              {header('rank', 'Rank')}
              {header('name', 'Employee')}
              {header('score', 'Score', 'The arrow compares with the previous period')}
              {COMPONENTS.map((c) => header(c.key, c.label, c.help))}
              {header('workload', 'Workload')}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.employeeId} className={cn(r.score === null && 'text-slate-400')}>
                <td className="font-semibold tabular-nums">{r.rank ?? '—'}</td>
                <td>
                  <Link to={profile(r.employeeId, days)} className="flex items-center gap-2.5 font-semibold whitespace-nowrap text-slate-900 hover:text-brand-700">
                    <Avatar name={r.fullName} src={r.avatarUrl} size="sm" />
                    <span>
                      {r.fullName}
                      <span className="block text-xs font-normal text-slate-500">{r.departmentName || 'No department'}</span>
                    </span>
                  </Link>
                </td>
                <td>
                  <div className="flex items-center gap-2">
                    {r.score !== null && <span className="w-8 text-lg font-bold text-slate-900 tabular-nums">{Math.round(r.score)}</span>}
                    <div className="flex flex-col items-start gap-0.5">
                      <GradeBadge grade={r.grade} />
                      {r.trend !== null && <Change value={r.trend} className="text-xs" />}
                    </div>
                  </div>
                </td>
                {COMPONENTS.map((c) => (
                  <td key={c.key}>
                    {r.components[c.key] === null ? (
                      '—'
                    ) : (
                      <div className="w-14">
                        <span className="text-xs font-semibold text-slate-700 tabular-nums">{Math.round(r.components[c.key])}</span>
                        <div className="mt-1 h-1.5 rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-brand-600" style={{ width: `${r.components[c.key]}%` }} />
                        </div>
                      </div>
                    )}
                  </td>
                ))}
                <td>
                  <div className="flex flex-col items-start gap-1">
                    <WorkloadBadge status={r.metrics.workloadStatus} />
                    <span className="text-xs text-slate-500 tabular-nums">{Math.round(r.metrics.workloadPercentage)}%</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
