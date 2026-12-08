/**
 * Employee performance: loads the raw data once, scores any time window with the
 * pure core and assembles the team and per-person views.
 * @author MD. Habibullah Sharif <https://habibullah.dev> (https://github.com/md8-habibullah)
 */
import * as repo from '../repositories/performanceRepository.js';
import * as reviewRepository from '../repositories/reviewRepository.js';
import * as S from './performanceScoring.js';
import { fromSqlDateTime, toSqlDate, toSqlDateTime } from '../utils/dates.js';
import { notFound } from '../utils/errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const TREND_WEEKS = 12;
// Each trend point looks back 8 weeks: shorter windows rarely hold the 3 tasks a score needs.
const TREND_WINDOW_DAYS = 56;
const GRADES = ['EXCELLENT', 'GOOD', 'FAIR', 'NEEDS_ATTENTION', 'NOT_ENOUGH_DATA'];

const groupBy = (rows, key) => {
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row[key])) map.set(row[key], []);
    map.get(row[key]).push(row);
  }
  return map;
};

const load = async (days) => {
  const now = Date.now();
  const from = now - days * DAY_MS;
  // Far enough back for the previous period and for the oldest trend point.
  const since = Math.min(from - days * DAY_MS, now - (TREND_WEEKS * 7 + TREND_WINDOW_DAYS) * DAY_MS);
  const [employees, completed, workDays] = await Promise.all([
    repo.listEmployees(toSqlDateTime(new Date(from))),
    repo.listCompletedTasks(toSqlDateTime(new Date(since))),
    repo.listWorkDays(toSqlDate(new Date(since)))
  ]);
  const tasks = completed.map((t) => ({
    employeeId: t.employee_id,
    taskId: t.task_id,
    title: t.title,
    priority: t.priority,
    projectName: t.project_name,
    deadline: t.deadline,
    completedAt: t.completed_at,
    completedMs: fromSqlDateTime(t.completed_at).getTime(),
    latenessHours: (fromSqlDateTime(t.completed_at) - fromSqlDateTime(t.deadline)) / 3600000,
    estimatedHours: Number(t.estimated_hours),
    loggedHours: Number(t.logged_hours),
    shared: Boolean(t.shared),
    reworkCount: Number(t.rework_count),
    rating: t.rating === null ? null : Number(t.rating)
  }));
  return { now, from, employees, tasks: groupBy(tasks, 'employeeId'), workDays: groupBy(workDays, 'employee_id') };
};

/** Scores every employee over (fromMs, toMs]. `current` adds today's overdue work to delivery. */
const scoreWindow = (data, fromMs, toMs, { current = false } = {}) => {
  const fromDate = toSqlDate(new Date(fromMs));
  const toDate = toSqlDate(new Date(toMs));
  const raw = data.employees.map((e) => {
    const completed = (data.tasks.get(e.id) ?? []).filter((t) => t.completedMs > fromMs && t.completedMs <= toMs);
    const logs = (data.workDays.get(e.id) ?? []).filter((d) => d.work_date >= fromDate && d.work_date <= toDate);
    const start = Math.max(fromMs, fromSqlDateTime(e.active_since).getTime());
    const workingDays = start <= toMs ? S.workingDaysBetween(start, toMs) : 0;
    const points = S.outputPoints(completed);
    const ratio = workingDays > 0 ? points / (e.daily_capacity_hours * workingDays) : null;
    return { e, completed, logs, workingDays, points, ratio };
  });
  const benchmark = S.outputBenchmark(raw.filter((r) => r.completed.length && r.ratio !== null).map((r) => r.ratio));

  return new Map(
    raw.map(({ e, completed, logs, workingDays, points, ratio }) => {
      const accuracies = S.accuracyScores(completed);
      const components = {
        delivery: S.deliveryScore(completed, current ? e.overdue_active : 0),
        quality: S.qualityScore(completed),
        output: S.outputScore(ratio, benchmark),
        accuracy: S.mean(accuracies),
        consistency: S.consistencyScore(logs.length, workingDays)
      };
      const score = completed.length >= S.MIN_COMPLETED ? S.round1(S.combine(components)) : null;
      for (const key of Object.keys(components)) components[key] = S.round1(components[key]);
      return [e.id, { components, score, completed, logs, workingDays, points, accuracies }];
    })
  );
};

const buildRow = (e, window, previous, data) => {
  const { components, score, completed, logs, workingDays, points, accuracies } = window;
  const onTime = completed.filter((t) => t.latenessHours <= 0);
  const late = completed.filter((t) => t.latenessHours > 0);
  const ratings = completed.filter((t) => t.rating !== null).map((t) => t.rating);
  const firstPass = completed.filter((t) => t.reworkCount === 0).length;
  const percentOf = (n) => (completed.length ? S.round1((100 * n) / completed.length) : null);
  const weeklyCapacity = e.daily_capacity_hours * 5;
  const workloadStatus =
    e.outstanding_hours > weeklyCapacity ? 'OVERLOADED' : e.outstanding_hours >= e.daily_capacity_hours * 3 ? 'OPTIMAL' : 'UNDERLOADED';
  const weekAgo = toSqlDate(new Date(data.now - 6 * DAY_MS));

  const metrics = {
    completedTasks: completed.length,
    onTimeTasks: onTime.length,
    onTimeRate: percentOf(onTime.length),
    avgLatenessHours: S.round1(S.mean(late.map((t) => t.latenessHours))),
    firstPassTasks: firstPass,
    firstPassRate: percentOf(firstPass),
    reworkCount: completed.reduce((sum, t) => sum + t.reworkCount, 0),
    averageRating: S.round1(S.mean(ratings)),
    ratingsCount: ratings.length,
    outputPoints: S.round1(points),
    estimatedHours: S.round1(completed.reduce((sum, t) => sum + t.estimatedHours, 0)),
    loggedHoursOnCompleted: S.round1(completed.reduce((sum, t) => sum + t.loggedHours, 0)),
    estimateAccuracy: components.accuracy,
    activeDays: logs.length,
    workingDays,
    hoursLogged: S.round1(logs.reduce((sum, d) => sum + Number(d.hours), 0)),
    activeTasks: e.active_tasks,
    overdueActive: e.overdue_active,
    workloadPercentage: S.round1((100 * e.outstanding_hours) / weeklyCapacity),
    workloadStatus,
    reassignedAway: e.reassigned_away
  };
  const flags = S.buildFlags({
    ...metrics,
    inProgressTasks: e.in_progress_tasks,
    hoursLast7Days: logs.filter((d) => d.work_date >= weekAgo).length,
    measuredTasks: accuracies.length
  });

  return {
    employeeId: e.id,
    employeeCode: e.employee_code,
    fullName: e.full_name,
    jobPosition: e.job_position,
    departmentId: e.department_id,
    departmentName: e.department_name,
    avatarUrl: e.avatar_url,
    score,
    grade: S.gradeFor(score),
    rank: null,
    previousScore: previous.score,
    trend: score !== null && previous.score !== null ? S.round1(score - previous.score) : null,
    components,
    metrics,
    flags,
    quadrant: S.quadrantFor(score, workloadStatus === 'OVERLOADED')
  };
};

/** Best first; people without enough data go last, by name. */
const ranked = (rows) => {
  const scored = rows.filter((r) => r.score !== null).sort((a, b) => b.score - a.score || a.fullName.localeCompare(b.fullName));
  const unscored = rows.filter((r) => r.score === null).sort((a, b) => a.fullName.localeCompare(b.fullName));
  return [...scored.map((r, i) => ({ ...r, rank: i + 1 })), ...unscored];
};

const evaluate = async (days) => {
  const data = await load(days);
  const current = scoreWindow(data, data.from, data.now, { current: true });
  const previous = scoreWindow(data, data.from - days * DAY_MS, data.from);
  const rows = data.employees.map((e) => buildRow(e, current.get(e.id), previous.get(e.id), data));
  const period = { days, from: toSqlDateTime(new Date(data.from)), to: toSqlDateTime(new Date(data.now)) };
  return { data, current, rows: ranked(rows), period };
};

const summarise = (rows) => {
  const scored = rows.filter((r) => r.score !== null);
  const total = (key) => rows.reduce((sum, r) => sum + r.metrics[key], 0);
  const share = (key) => (total('completedTasks') ? S.round1((100 * total(key)) / total('completedTasks')) : null);
  const ratingCount = total('ratingsCount');
  const ratingSum = rows.reduce((sum, r) => sum + (r.metrics.averageRating ?? 0) * r.metrics.ratingsCount, 0);
  return {
    employees: rows.length,
    scored: scored.length,
    averageScore: S.round1(S.mean(scored.map((r) => r.score))),
    onTimeRate: share('onTimeTasks'),
    firstPassRate: share('firstPassTasks'),
    averageRating: ratingCount ? S.round1(ratingSum / ratingCount) : null,
    overloaded: rows.filter((r) => r.metrics.workloadStatus === 'OVERLOADED').length,
    needsAttention: rows.filter((r) => r.grade === 'NEEDS_ATTENTION' || r.flags.some((f) => f.severity === 'HIGH')).length,
    gradeCounts: Object.fromEntries(GRADES.map((g) => [g, rows.filter((r) => r.grade === g).length]))
  };
};

export const getTeamPerformance = async ({ days, departmentId }) => {
  const { rows, period } = await evaluate(days);
  const employees = departmentId ? ranked(rows.filter((r) => r.departmentId === departmentId)) : rows;
  return { period, weights: S.WEIGHTS, summary: summarise(employees), employees };
};

const weeklyTrend = (data, employeeId) => {
  const today = new Date(data.now);
  const monday = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - ((today.getUTCDay() + 6) % 7));
  return Array.from({ length: TREND_WEEKS }, (_, i) => {
    const start = monday - (TREND_WEEKS - 1 - i) * 7 * DAY_MS;
    const end = Math.min(start + 7 * DAY_MS - 1, data.now);
    const done = (data.tasks.get(employeeId) ?? []).filter((t) => t.completedMs >= start && t.completedMs <= end);
    const [first, last] = [toSqlDate(new Date(start)), toSqlDate(new Date(end))];
    const logs = (data.workDays.get(employeeId) ?? []).filter((d) => d.work_date >= first && d.work_date <= last);
    return {
      weekStart: first,
      completed: done.length,
      onTime: done.filter((t) => t.latenessHours <= 0).length,
      hours: S.round1(logs.reduce((sum, d) => sum + Number(d.hours), 0)),
      score: scoreWindow(data, end - TREND_WINDOW_DAYS * DAY_MS, end).get(employeeId).score
    };
  });
};

export const getEmployeePerformance = async (employeeId, { days }) => {
  const { data, current, rows, period } = await evaluate(days);
  const employee = rows.find((r) => r.employeeId === employeeId);
  if (!employee) throw notFound('Performance is tracked for active employee accounts only.');

  const scored = rows.filter((r) => r.score !== null);
  const average = (pick) => S.round1(S.mean(scored.map(pick).filter((v) => v !== null)));
  const reviews = await reviewRepository.listForEmployee(employeeId, period.from);

  return {
    period,
    weights: S.WEIGHTS,
    employee,
    teamAverage: {
      score: average((r) => r.score),
      components: Object.fromEntries(Object.keys(S.WEIGHTS).map((key) => [key, average((r) => r.components[key])]))
    },
    weeklyTrend: weeklyTrend(data, employeeId),
    tasks: current.get(employeeId).completed.map((t) => ({
      taskId: t.taskId,
      title: t.title,
      priority: t.priority,
      projectName: t.projectName,
      deadline: t.deadline,
      completedAt: t.completedAt,
      onTime: t.latenessHours <= 0,
      latenessHours: S.round1(Math.max(0, t.latenessHours)),
      estimatedHours: t.estimatedHours,
      loggedHours: S.round1(t.loggedHours),
      reworkCount: t.reworkCount,
      rating: t.rating
    })),
    reviews: reviews.map((r) => ({
      taskId: r.task_id,
      taskTitle: r.task_title,
      rating: r.rating,
      note: r.note,
      reviewerName: r.reviewer_name,
      createdAt: r.created_at
    }))
  };
};
