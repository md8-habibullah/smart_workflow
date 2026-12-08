/**
 * Employee performance: pure scoring core (no imports, like allocationScoring.js).
 * Five explainable 0–100 components; a missing component is left out and the
 * remaining weights are re-normalised.
 * @author MD. Habibullah Sharif <https://habibullah.dev> (https://github.com/md8-habibullah)
 */

export const WEIGHTS = Object.freeze({ delivery: 0.3, quality: 0.25, output: 0.2, accuracy: 0.15, consistency: 0.1 });

/** Fewer completed tasks than this in a period gives no score at all. */
export const MIN_COMPLETED = 3;

const PRIORITY_WEIGHT = { LOW: 0.8, MEDIUM: 1, HIGH: 1.2, CRITICAL: 1.5 };
const DAY_MS = 24 * 60 * 60 * 1000;

export const round1 = (value) => (value === null || value === undefined ? null : Math.round(value * 10) / 10);

export const mean = (values) => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null);

const clamp = (value) => Math.min(100, Math.max(0, value));

/** Mon–Fri calendar days from `fromMs` to `toMs`, both ends included (UTC). */
export const workingDaysBetween = (fromMs, toMs) => {
  let count = 0;
  for (let day = Math.floor(fromMs / DAY_MS); day <= Math.floor(toMs / DAY_MS); day += 1) {
    const weekday = new Date(day * DAY_MS).getUTCDay();
    if (weekday !== 0 && weekday !== 6) count += 1;
  }
  return count;
};

/** Linear-interpolated percentile, p in 0–1. */
export const percentile = (values, p) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * p;
  const low = Math.floor(index);
  const high = Math.ceil(index);
  return sorted[low] + (sorted[high] - sorted[low]) * (index - low);
};

/** On time = 100; late starts at 60 and loses 10 per day late. Open overdue work costs extra. */
export const deliveryScore = (completed, overdueActive = 0) => {
  if (!completed.length) return overdueActive ? clamp(100 - 25 * overdueActive) : null;
  const perTask = completed.map((t) => (t.latenessHours <= 0 ? 100 : Math.max(0, 60 - 10 * (t.latenessHours / 24))));
  return clamp(mean(perTask) - 10 * overdueActive);
};

/** Share approved without being sent back, blended 50/50 with manager ratings when there are any. */
export const qualityScore = (completed) => {
  if (!completed.length) return null;
  const firstPass = (100 * completed.filter((t) => t.reworkCount === 0).length) / completed.length;
  const rating = mean(completed.filter((t) => t.rating !== null).map((t) => t.rating));
  return rating === null ? firstPass : 0.5 * firstPass + 0.5 * ((rating - 1) / 4) * 100;
};

/** 100 when logged hours equal the estimate, 0 at double or half. Shared tasks are not measured. */
export const accuracyScores = (completed) =>
  completed
    .filter((t) => !t.shared && t.loggedHours > 0 && t.estimatedHours > 0)
    .map((t) => 100 * Math.max(0, 1 - Math.abs(Math.log(t.loggedHours / t.estimatedHours)) / Math.LN2));

export const outputPoints = (completed) =>
  completed.reduce((sum, t) => sum + t.estimatedHours * (PRIORITY_WEIGHT[t.priority] ?? 1), 0);

/** The team's 75th percentile of output per available hour earns 100. */
export const outputBenchmark = (ratios) => Math.max(0.05, ratios.length >= 2 ? percentile(ratios, 0.75) : 0.5);

export const outputScore = (ratio, benchmark) => (ratio === null ? null : clamp((100 * ratio) / benchmark));

export const consistencyScore = (activeDays, workingDays) => (workingDays > 0 ? clamp((100 * activeDays) / workingDays) : null);

export const combine = (components) => {
  let total = 0;
  let weight = 0;
  for (const [key, w] of Object.entries(WEIGHTS)) {
    if (components[key] !== null) {
      total += components[key] * w;
      weight += w;
    }
  }
  return weight ? total / weight : null;
};

export const gradeFor = (score) => {
  if (score === null) return 'NOT_ENOUGH_DATA';
  if (score >= 85) return 'EXCELLENT';
  if (score >= 70) return 'GOOD';
  if (score >= 55) return 'FAIR';
  return 'NEEDS_ATTENTION';
};

/** Performance against workload: who to reward, protect, coach or relieve. */
export const quadrantFor = (score, overloaded) => {
  if (score === null) return null;
  if (score >= 70) return overloaded ? 'BURNOUT_RISK' : 'STAR';
  return overloaded ? 'REBALANCE' : 'COACHING';
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Concrete, numbered reasons: a manager should never see a bare low score. */
export const buildFlags = (m) => {
  const flags = [];
  const add = (code, severity, message) => flags.push({ code, severity, message });
  if (m.overdueActive >= 1) add('OVERDUE_TASKS', m.overdueActive >= 2 ? 'HIGH' : 'MEDIUM', `${plural(m.overdueActive, 'open task')} past the deadline`);
  if (m.completedTasks >= MIN_COMPLETED && m.onTimeRate < 60) add('LOW_ON_TIME', 'HIGH', `Only ${m.onTimeTasks} of ${m.completedTasks} tasks delivered on time`);
  if (m.reworkCount >= 2) add('REWORK', 'MEDIUM', `Work sent back for changes ${m.reworkCount} times`);
  if (m.ratingsCount >= 2 && m.averageRating < 3) add('LOW_RATING', 'HIGH', `Average manager rating ${m.averageRating} of 5`);
  if (m.workloadStatus === 'OVERLOADED') add('OVERLOADED', 'MEDIUM', `Workload at ${Math.round(m.workloadPercentage)}% of weekly capacity`);
  if (m.inProgressTasks >= 1 && m.hoursLast7Days === 0) add('INACTIVE', 'MEDIUM', 'Work in progress but no hours logged in the last 7 days');
  if (m.measuredTasks >= MIN_COMPLETED && m.estimateAccuracy < 50) add('POOR_ESTIMATES', 'LOW', 'Logged hours are often far from the estimates');
  if (m.completedTasks < MIN_COMPLETED) add('NOT_ENOUGH_DATA', 'LOW', `${plural(m.completedTasks, 'completed task')} in this period; ${MIN_COMPLETED} are needed for a score`);
  return flags;
};
