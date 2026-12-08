import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, Info } from 'lucide-react'
import { performanceApi } from '../../lib/endpoints'
import { formatDate, hours, timeAgo } from '../../lib/format'
import { Card, CardHeader, EmptyState, QueryView, cn } from '../ui'
import { PriorityBadge, WorkloadBadge } from '../badges'
import { Stars } from '../StarRating'
import { CHART, COMPONENTS, Change, GradeBadge, show } from './shared'

/** One person's score, breakdown, trend and evidence. Without `employeeId` it shows the signed-in employee. */
export default function EmployeePerformancePanel({ employeeId, days }) {
  const query = useQuery({
    queryKey: ['performance', String(employeeId ?? 'me'), days],
    queryFn: () => (employeeId ? performanceApi.employee(employeeId, { days }) : performanceApi.me({ days })),
  })
  return <QueryView query={query}>{(data) => <Panel data={data} />}</QueryView>
}

function Panel({ data }) {
  const { employee, teamAverage, weeklyTrend, tasks, reviews, period } = data
  const { metrics, components, flags } = employee
  const weeks = weeklyTrend.map((w) => ({ week: formatDate(w.weekStart).replace(/,? \d{4}$/, ''), score: w.score, onTime: w.onTime, late: w.completed - w.onTime }))

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
            <p className="text-6xl font-bold tracking-tight text-slate-900 tabular-nums">{employee.score === null ? '—' : Math.round(employee.score)}</p>
            <p className="pb-2 text-sm text-slate-500">out of 100</p>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <GradeBadge grade={employee.grade} />
            {employee.rank !== null && <span>Ranked {employee.rank} in the team</span>}
          </div>
          {employee.trend !== null && (
            <p className="mt-2 text-sm text-slate-500">
              <Change value={employee.trend} /> compared with the previous {period.days} days
            </p>
          )}
          <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-slate-100 pt-4 text-sm">
            <Fact label="Tasks completed" value={metrics.completedTasks} />
            <Fact label="On time" value={show(metrics.onTimeRate, '%')} />
            <Fact label="Approved first time" value={show(metrics.firstPassRate, '%')} />
            <Fact label="Manager rating" value={show(metrics.averageRating, ' / 5')} />
            <Fact label="Hours logged" value={hours(metrics.hoursLogged)} />
            <Fact label="Open tasks" value={`${metrics.activeTasks} (${metrics.overdueActive} overdue)`} />
          </dl>
          <div className="mt-4 flex items-center justify-between text-sm">
            <span className="text-slate-500">Workload {Math.round(metrics.workloadPercentage)}%</span>
            <WorkloadBadge status={metrics.workloadStatus} />
          </div>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader title="Score breakdown" description="The marker on each bar is the team average" />
          <ul className="space-y-4">
            {COMPONENTS.map(({ key, label, help }) => (
              <li key={key}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium text-slate-800">
                    {label} <span className="font-normal text-slate-500">{Math.round(data.weights[key] * 100)}%</span>
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">{components[key] === null ? '—' : Math.round(components[key])}</span>
                </div>
                <div className="relative mt-1.5 h-2 rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-brand-600" style={{ width: `${components[key] ?? 0}%` }} />
                  {teamAverage.components[key] !== null && (
                    <span
                      className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 rounded bg-slate-700"
                      style={{ left: `${teamAverage.components[key]}%` }}
                      title={`Team average ${Math.round(teamAverage.components[key])}`}
                    />
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-500">{help}</p>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {flags.length > 0 && (
        <Card>
          <CardHeader title="What to look at" />
          <ul className="space-y-2">
            {flags.map((f) => {
              const Icon = f.severity === 'LOW' ? Info : AlertTriangle
              return (
                <li key={f.code} className="flex items-start gap-2 text-sm text-slate-700">
                  <Icon className={cn('mt-0.5 size-4 shrink-0', f.severity === 'HIGH' ? 'text-red-600' : f.severity === 'MEDIUM' ? 'text-amber-600' : 'text-slate-400')} />
                  {f.message}
                </li>
              )
            })}
          </ul>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Score, last 12 weeks" description="Each point looks back 8 weeks" />
          {weeks.some((w) => w.score !== null) ? (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={weeks} margin={{ top: 8, right: 8 }}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="week" tick={CHART.tick} tickLine={false} axisLine={{ stroke: CHART.axis }} />
                <YAxis domain={[0, 100]} width={32} tick={CHART.tick} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={CHART.tooltip} />
                <Line dataKey="score" name="Score" stroke={CHART.brand} strokeWidth={2} dot={{ r: 4, fill: CHART.brand }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <EmptyState title="Not enough history yet" description="A score needs 3 completed tasks within 8 weeks." className="py-8" />
          )}
        </Card>
        <Card>
          <CardHeader title="Tasks completed per week" />
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={weeks} margin={{ top: 8, right: 8 }}>
              <CartesianGrid stroke={CHART.grid} vertical={false} />
              <XAxis dataKey="week" tick={CHART.tick} tickLine={false} axisLine={{ stroke: CHART.axis }} />
              <YAxis allowDecimals={false} width={32} tick={CHART.tick} tickLine={false} axisLine={false} />
              <Tooltip contentStyle={CHART.tooltip} cursor={{ fill: CHART.grid }} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="onTime" name="On time" stackId="done" fill={CHART.onTime} stroke="#fff" maxBarSize={24} isAnimationActive={false} />
              <Bar dataKey="late" name="Late" stackId="done" fill={CHART.late} stroke="#fff" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>

      <Card padded={false} className="overflow-hidden">
        <CardHeader title="Completed tasks" className="mb-0 p-5" />
        {tasks.length === 0 ? (
          <EmptyState title="Nothing completed in this period" className="py-8" />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Priority</th>
                  <th>Completed</th>
                  <th>Delivery</th>
                  <th>Logged / estimate</th>
                  <th>Sent back</th>
                  <th>Rating</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tasks.map((t) => (
                  <tr key={t.taskId}>
                    <td>
                      <Link to={`/app/tasks/${t.taskId}`} className="font-semibold text-slate-900 hover:text-brand-700">
                        {t.title}
                      </Link>
                      <p className="text-xs text-slate-500">{t.projectName}</p>
                    </td>
                    <td><PriorityBadge priority={t.priority} /></td>
                    <td className="whitespace-nowrap text-slate-600">{formatDate(t.completedAt)}</td>
                    <td className={cn('whitespace-nowrap font-medium', t.onTime ? 'text-emerald-700' : 'text-red-600')}>
                      {t.onTime ? 'On time' : t.latenessHours < 24 ? `${Math.ceil(t.latenessHours)}h late` : `${Math.round(t.latenessHours / 24)}d late`}
                    </td>
                    <td className="whitespace-nowrap tabular-nums">{hours(t.loggedHours)} / {hours(t.estimatedHours)}</td>
                    <td className="tabular-nums">{t.reworkCount || '—'}</td>
                    <td><Stars value={t.rating} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {reviews.length > 0 && (
        <Card>
          <CardHeader title="Manager reviews" />
          <ul className="divide-y divide-slate-100">
            {reviews.slice(0, 6).map((r) => (
              <li key={`${r.taskId}-${r.createdAt}`} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link to={`/app/tasks/${r.taskId}`} className="text-sm font-semibold text-slate-900 hover:text-brand-700">{r.taskTitle}</Link>
                  <Stars value={r.rating} />
                </div>
                {r.note && <p className="mt-1 text-sm text-slate-600">{r.note}</p>}
                <p className="mt-1 text-xs text-slate-500">{r.reviewerName}, {timeAgo(r.createdAt)}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}

function Fact({ label, value }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="font-semibold text-slate-900 tabular-nums">{value}</dd>
    </div>
  )
}
