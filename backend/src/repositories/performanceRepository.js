/** Raw data for employee performance; all scoring happens in performanceScoring.js. */
import { defaultExecutor } from '../config/db.js';
import { REMAINING_HOURS_SQL } from './employeeRepository.js';

const ACTIVE = `('ASSIGNED', 'IN_PROGRESS', 'REVIEW')`;

/** Every assignable employee with current workload. Same population and workload rule as the reports. */
export const listEmployees = (from, ex = defaultExecutor) =>
  ex.query(
    `WITH load AS (
       SELECT ta.employee_id,
              COUNT(*) AS active_tasks,
              SUM(t.status = 'IN_PROGRESS') AS in_progress_tasks,
              SUM(t.deadline < DATETIME('now')) AS overdue_active,
              SUM(${REMAINING_HOURS_SQL}) AS outstanding_hours
       FROM task_assignments ta
       INNER JOIN tasks t ON t.id = ta.task_id
       WHERE ta.is_current = 1 AND t.status IN ${ACTIVE}
       GROUP BY ta.employee_id
     )
     SELECT
       e.id, e.employee_code, e.full_name, e.job_position, e.department_id, d.name AS department_name,
       e.daily_capacity_hours,
       CASE WHEN u.avatar_file IS NOT NULL THEN '/api/files/avatars/' || u.avatar_file END AS avatar_url,
       MIN(e.created_at, COALESCE((SELECT MIN(x.assigned_at) FROM task_assignments x WHERE x.employee_id = e.id), e.created_at)) AS active_since,
       COALESCE(l.active_tasks, 0) AS active_tasks,
       COALESCE(l.in_progress_tasks, 0) AS in_progress_tasks,
       COALESCE(l.overdue_active, 0) AS overdue_active,
       COALESCE(l.outstanding_hours, 0) AS outstanding_hours,
       (SELECT COUNT(*) FROM task_assignments x
          WHERE x.employee_id = e.id AND x.is_current = 0 AND x.unassigned_at > ?
            AND COALESCE(x.reassignment_reason, '') != 'Task cancelled') AS reassigned_away
     FROM employees e
     INNER JOIN users u ON u.id = e.user_id
     LEFT JOIN departments d ON d.id = e.department_id
     LEFT JOIN load l ON l.employee_id = e.id
     WHERE e.is_active = 1 AND u.is_active = 1 AND u.approval_status = 'APPROVED' AND u.role = 'EMPLOYEE'
     ORDER BY e.full_name`,
    [from]
  );

/** Tasks completed after `from`, credited to their current (final) assignee. */
export const listCompletedTasks = (from, ex = defaultExecutor) =>
  ex.query(
    `SELECT
       ta.employee_id, t.id AS task_id, t.title, t.priority, p.name AS project_name,
       t.deadline, t.completed_at, t.estimated_hours,
       (SELECT COALESCE(SUM(wl.hours_worked), 0) FROM work_logs wl WHERE wl.task_id = t.id) AS logged_hours,
       EXISTS (SELECT 1 FROM work_logs wl WHERE wl.task_id = t.id AND wl.employee_id != ta.employee_id) AS shared,
       (SELECT COUNT(*) FROM task_history h
          WHERE h.task_id = t.id AND h.action = 'STATUS_CHANGED' AND h.details LIKE 'REVIEW → IN_PROGRESS%'
            AND h.created_at >= ta.assigned_at) AS rework_count,
       (SELECT r.rating FROM task_reviews r
          WHERE r.task_id = t.id AND r.employee_id = ta.employee_id
          ORDER BY r.created_at DESC, r.id DESC LIMIT 1) AS rating
     FROM tasks t
     INNER JOIN task_assignments ta ON ta.task_id = t.id AND ta.is_current = 1
     INNER JOIN projects p ON p.id = t.project_id
     WHERE t.status = 'COMPLETED' AND t.completed_at > ?
     ORDER BY t.completed_at DESC, t.id DESC`,
    [from]
  );

export const listWorkDays = (fromDate, ex = defaultExecutor) =>
  ex.query(
    `SELECT employee_id, work_date, SUM(hours_worked) AS hours
     FROM work_logs WHERE work_date >= ?
     GROUP BY employee_id, work_date`,
    [fromDate]
  );
