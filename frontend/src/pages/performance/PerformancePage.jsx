import { useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { departmentsApi, performanceApi } from '../../lib/endpoints'
import { exportCsv } from '../../lib/csv'
import { Button, PageHeader, QueryView, Select, Tabs } from '../../components/ui'
import EmployeePerformancePanel from '../../components/performance/EmployeePerformancePanel'
import TeamPerformance from '../../components/performance/TeamPerformance'
import { PERIODS, periodFrom } from '../../components/performance/shared'

const toCsvRows = (rows) =>
  rows.map((r) => ({
    rank: r.rank,
    employee: r.fullName,
    code: r.employeeCode,
    department: r.departmentName,
    score: r.score,
    grade: r.grade,
    change: r.trend,
    ...r.components,
    completed: r.metrics.completedTasks,
    onTimeRate: r.metrics.onTimeRate,
    firstPassRate: r.metrics.firstPassRate,
    averageRating: r.metrics.averageRating,
    workloadPercentage: r.metrics.workloadPercentage,
    reasons: r.flags.map((f) => f.message).join('; '),
  }))

export default function PerformancePage() {
  const { isAdmin } = useAuth()
  const [params, setParams] = useSearchParams()
  const days = periodFrom(params)
  const departmentId = params.get('department') || ''

  const setParam = (key, value) =>
    setParams(
      (current) => {
        if (value) current.set(key, value)
        else current.delete(key)
        return current
      },
      { replace: true },
    )

  const periodTabs = <Tabs tabs={PERIODS} value={days} onChange={(v) => setParam('days', v)} />

  if (!isAdmin) {
    return (
      <div>
        <PageHeader title="My performance" description="Your score and what it is based on. Only you and your managers can see it." actions={periodTabs} />
        <EmployeePerformancePanel days={Number(days)} />
      </div>
    )
  }
  return <Team days={Number(days)} departmentId={departmentId} setParam={setParam} periodTabs={periodTabs} />
}

function Team({ days, departmentId, setParam, periodTabs }) {
  const departments = useQuery({ queryKey: ['departments'], queryFn: departmentsApi.list })
  const query = useQuery({
    queryKey: ['performance', 'team', days, departmentId],
    queryFn: () => performanceApi.team({ days, departmentId: departmentId || undefined }),
    placeholderData: keepPreviousData,
  })

  return (
    <div>
      <PageHeader
        title="Performance"
        description="How the team is delivering, who needs support and who has room for more."
        actions={
          <>
            {periodTabs}
            <Select aria-label="Department" className="w-auto" value={departmentId} onChange={(e) => setParam('department', e.target.value)}>
              <option value="">All departments</option>
              {departments.data?.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </Select>
            <Button variant="secondary" icon={Download} disabled={!query.data?.employees.length} onClick={() => exportCsv('performance', toCsvRows(query.data.employees))}>
              Export CSV
            </Button>
          </>
        }
      />
      <QueryView query={query}>{(data) => <TeamPerformance data={data} />}</QueryView>
    </div>
  )
}
