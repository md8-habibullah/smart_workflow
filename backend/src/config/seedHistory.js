/*
 * Older delivered work for the performance dashboard. It lives in an archived
 * project and every assignment is more than 30 days old, so it changes nothing
 * about today's workload, open tasks or the allocation engine's fairness score.
 */
const ARCHIVED_PROJECT = { id: 4, name: 'Internal Tools v1 (delivered)', createdBy: 2 };
const REVIEWER = 2; // admin user
const FIRST_TASK_ID = 16;
const DAY_MS = 24 * 60 * 60 * 1000;

// [completed days ago, estimate h, priority, days late (≤0 = on time), logged ÷ estimate, sent back, rating, title]
const HISTORY = {
  // employee 3, John: consistently strong
  3: [
    [33, 18, 'HIGH', -1, 1.0, 0, 5, 'Authentication service'],
    [44, 16, 'CRITICAL', -1, 1.05, 0, 5, 'Payment webhook handler'],
    [55, 14, 'MEDIUM', 0, 0.95, 0, 4, 'Audit log endpoint'],
    [68, 20, 'HIGH', -2, 1.0, 0, 5, 'Search indexing job'],
    [80, 12, 'MEDIUM', -1, 1.1, 0, 4, 'File export API'],
    [105, 16, 'HIGH', 0, 1.1, 0, 4, 'Session storage refactor'],
    [130, 14, 'MEDIUM', -1, 1.0, 0, 4, 'Mailer integration'],
    [155, 12, 'MEDIUM', 1, 1.2, 0, 4, 'Legacy API cleanup']
  ],
  // employee 8, Nusrat: solid and improving
  8: [
    [36, 14, 'HIGH', 0, 1.1, 0, 5, 'Employee directory page'],
    [50, 12, 'MEDIUM', -1, 0.9, 0, 4, 'Leave request form'],
    [64, 16, 'MEDIUM', 0, 1.15, 1, 4, 'Dashboard widgets'],
    [78, 10, 'HIGH', -1, 1.0, 0, 4, 'Role permission screens'],
    [110, 12, 'MEDIUM', 2, 1.3, 1, 3, 'Notification centre'],
    [135, 10, 'LOW', 0, 1.2, 0, 4, 'Profile settings page'],
    [160, 8, 'MEDIUM', 1, 1.25, 0, 3, 'Table sorting and filters']
  ],
  // employee 4, Jane: good design work, sometimes late
  4: [
    [38, 12, 'MEDIUM', 0, 1.1, 0, 4, 'Icon set'],
    [57, 10, 'HIGH', 1, 1.3, 1, 3, 'Landing page layout'],
    [74, 8, 'LOW', -1, 0.9, 0, 4, 'Email templates design'],
    [100, 10, 'MEDIUM', 0, 1.0, 0, 4, 'Style audit'],
    [125, 8, 'MEDIUM', 2, 1.4, 1, 3, 'Mobile navigation concept'],
    [150, 12, 'HIGH', 0, 1.1, 0, 4, 'Component library draft']
  ],
  // employee 7, Rahim: steady
  7: [
    [41, 10, 'MEDIUM', 0, 1.2, 0, 4, 'Release checklist automation'],
    [66, 12, 'HIGH', 1, 1.25, 0, 3, 'Load test scripts'],
    [108, 8, 'MEDIUM', 0, 1.0, 0, 4, 'Device compatibility matrix'],
    [132, 10, 'MEDIUM', 0, 1.1, 0, 4, 'Bug triage backlog'],
    [158, 8, 'LOW', 1, 1.3, 0, 3, 'Test data refresh']
  ],
  // employee 5, Alex: slipping lately (late, reworked, over estimate)
  5: [
    [34, 12, 'HIGH', 4, 1.8, 2, 2, 'Offline sync screen'],
    [52, 10, 'MEDIUM', 3, 1.6, 1, 2, 'Deep link handling'],
    [70, 14, 'MEDIUM', 2, 1.5, 1, 3, 'Biometric login'],
    [82, 8, 'LOW', -1, 1.2, 0, 3, 'Splash and app icons'],
    [102, 12, 'MEDIUM', 0, 1.1, 0, 4, 'Camera upload flow'],
    [128, 10, 'HIGH', -1, 1.0, 0, 4, 'Crash reporting setup'],
    [152, 12, 'MEDIUM', 0, 1.15, 0, 4, 'Theme switching']
  ]
};

const NOTES = {
  5: 'Excellent work, delivered cleanly.',
  4: 'Good result.',
  3: 'Acceptable after follow-up.',
  2: 'Needed repeated corrections and arrived late.'
};

/** The last `count` weekdays up to `daysAgo` days before today, as YYYY-MM-DD. */
const weekdaysBefore = (daysAgo, count) => {
  const dates = [];
  for (let offset = daysAgo; dates.length < count; offset += 1) {
    const date = new Date(Date.now() - offset * DAY_MS);
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6) dates.push(date.toISOString().slice(0, 10));
  }
  return dates;
};

export const seedPerformanceHistory = (run) => {
  run(
    `INSERT OR IGNORE INTO projects (id, name, description, department_id, start_date, end_date, is_archived, created_by)
     VALUES (?, ?, 'Delivered work kept for performance history', 1, DATE('now', '-200 days'), DATE('now', '-31 days'), 1, ?)`,
    [ARCHIVED_PROJECT.id, ARCHIVED_PROJECT.name, ARCHIVED_PROJECT.createdBy]
  );

  let taskId = FIRST_TASK_ID;
  for (const [employee, rows] of Object.entries(HISTORY)) {
    const employeeId = Number(employee);
    const userId = employeeId; // seed users and employees share ids
    for (const [done, hours, priority, late, ratio, rework, rating, title] of rows) {
      const completed = `-${done} days`;
      const assigned = `-${done + 7} days`;
      run(
        `INSERT OR IGNORE INTO tasks
           (id, title, description, project_id, priority, estimated_hours, deadline, status, created_by, created_at, updated_at, completed_at)
         VALUES (?, ?, NULL, ?, ?, ?, DATETIME('now', ?, 'start of day', '+17 hours'), 'COMPLETED', ?,
                 DATETIME('now', ?), DATETIME('now', ?), DATETIME('now', ?, 'start of day', '+15 hours'))`,
        [taskId, title, ARCHIVED_PROJECT.id, priority, hours, `-${done + late} days`, REVIEWER, assigned, completed, completed]
      );
      run(
        `INSERT INTO task_assignments (task_id, employee_id, assigned_by, assigned_at, is_current)
         VALUES (?, ?, ?, DATETIME('now', ?), 1)`,
        [taskId, employeeId, REVIEWER, assigned]
      );

      const logged = Math.round(hours * ratio * 2) / 2;
      const chunks = Math.ceil(logged / 3);
      weekdaysBefore(done, chunks).forEach((date, i) => {
        const part = i === chunks - 1 ? logged - 3 * (chunks - 1) : 3;
        run('INSERT INTO work_logs (task_id, employee_id, work_date, hours_worked) VALUES (?, ?, ?, ?)', [taskId, employeeId, date, part]);
      });

      const history = [
        [REVIEWER, 'ASSIGNED', 'Assigned from the delivery backlog', assigned],
        ...Array.from({ length: rework }, () => [REVIEWER, 'STATUS_CHANGED', 'REVIEW → IN_PROGRESS — changes requested', `-${done + 1} days`]),
        [userId, 'STATUS_CHANGED', 'IN_PROGRESS → REVIEW', completed],
        [REVIEWER, 'STATUS_CHANGED', 'REVIEW → COMPLETED', completed]
      ];
      for (const [actor, action, details, when] of history) {
        run("INSERT INTO task_history (task_id, actor_id, action, details, created_at) VALUES (?, ?, ?, ?, DATETIME('now', ?))", [
          taskId,
          actor,
          action,
          details,
          when
        ]);
      }
      run("INSERT INTO task_reviews (task_id, employee_id, reviewer_id, rating, note, created_at) VALUES (?, ?, ?, ?, ?, DATETIME('now', ?))", [
        taskId,
        employeeId,
        REVIEWER,
        rating,
        NOTES[rating],
        completed
      ]);
      taskId += 1;
    }
  }
};
