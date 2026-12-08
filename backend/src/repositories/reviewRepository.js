/** Manager ratings (task_reviews), written when an admin approves finished work. */
import { defaultExecutor } from '../config/db.js';

export const addReview = ({ taskId, employeeId, reviewerId, rating, note }, ex = defaultExecutor) =>
  ex.query('INSERT INTO task_reviews (task_id, employee_id, reviewer_id, rating, note) VALUES (?, ?, ?, ?, ?)', [
    taskId,
    employeeId,
    reviewerId,
    rating,
    note || null
  ]);

const REVIEW_SELECT = `
  SELECT r.task_id, r.employee_id, r.rating, r.note, r.created_at, t.title AS task_title,
         COALESCE(e.full_name, u.email) AS reviewer_name
  FROM task_reviews r
  INNER JOIN tasks t ON t.id = r.task_id
  INNER JOIN users u ON u.id = r.reviewer_id
  LEFT JOIN employees e ON e.user_id = r.reviewer_id`;

export const getLatestForTask = (taskId, ex = defaultExecutor) =>
  ex.queryOne(`${REVIEW_SELECT} WHERE r.task_id = ? ORDER BY r.created_at DESC, r.id DESC LIMIT 1`, [taskId]);

export const listForEmployee = (employeeId, from, ex = defaultExecutor) =>
  ex.query(`${REVIEW_SELECT} WHERE r.employee_id = ? AND r.created_at > ? ORDER BY r.created_at DESC, r.id DESC LIMIT 50`, [
    employeeId,
    from
  ]);
