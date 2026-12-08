# Employee Performance

| | |
| --- | --- |
| Scoring core (pure, no imports) | [`performanceScoring.js`](../../backend/src/services/performanceScoring.js) |
| Data loading and views | [`performanceService.js`](../../backend/src/services/performanceService.js), [`performanceRepository.js`](../../backend/src/repositories/performanceRepository.js) |
| Manager ratings | table `task_reviews` (migration 7), [`reviewRepository.js`](../../backend/src/repositories/reviewRepository.js) |
| UI | `/app/performance`, the Performance tab on `/app/employees/:id`, the rating field when approving a task |
| Tests | [`performance.test.js`](../../backend/tests/performance.test.js) |

The module answers: who is delivering well, who is struggling and **why**, and who has room for more work. It supports a manager's judgement; it **never changes allocation**.

## Who can see what

Admins see the team and every employee. An employee sees only their own score (`/performance/me`), including their rank number and the team average, never another person's figures. A past assignee of a task does not see someone else's rating, and ratings are not written into task history.

## Score

Population: active, approved `EMPLOYEE` accounts. A completed task counts for its current (final) assignee, in the period where `completed_at` falls.

```
total = 0.30·Delivery + 0.25·Quality + 0.20·Output + 0.15·Estimates + 0.10·Consistency
```

| Part | How it is computed |
| --- | --- |
| **Delivery** | Per task: on time = 100; late = `max(0, 60 − 10·days late)`. Mean, minus 10 for each task that is open and overdue today (current period only). With overdue work but nothing completed: `100 − 25·overdue` |
| **Quality** | Share of tasks approved without being sent back (`REVIEW → IN_PROGRESS`). When ratings exist: half that share, half `(average rating − 1) / 4` |
| **Output** | Σ estimated hours × priority weight (LOW 0.8, MEDIUM 1, HIGH 1.2, CRITICAL 1.5), divided by daily capacity × working days. The team's 75th percentile of this ratio scores 100 (0.5 if fewer than two people completed anything; never below 0.05) |
| **Estimates** | Per task `100·max(0, 1 − |ln(logged / estimate)| / ln 2)`: exact = 100, double or half = 0. Tasks where someone else also logged hours are skipped |
| **Consistency** | Weekdays with logged work ÷ weekdays in the period (counted from the person's first assignment or profile date) |

- A part with no data is left out and the other weights are re-normalised.
- **Fewer than 3 completed tasks → no score** ("Not enough data"), no rank.
- Grades: ≥ 85 Excellent, ≥ 70 Good, ≥ 55 Fair, otherwise Needs attention.
- **Change** compares with the previous period of the same length.
- **Trend chart:** 12 weekly points, each scoring the 8 weeks before it.

## Reasons (flags)

| Code | When | Severity |
| --- | --- | --- |
| `OVERDUE_TASKS` | open tasks past deadline | HIGH from 2, else MEDIUM |
| `LOW_ON_TIME` | under 60% on time (3+ tasks) | HIGH |
| `LOW_RATING` | average below 3 (2+ ratings) | HIGH |
| `REWORK` | sent back 2+ times | MEDIUM |
| `OVERLOADED` | remaining effort above weekly capacity | MEDIUM |
| `INACTIVE` | task in progress, nothing logged for 7 days | MEDIUM |
| `POOR_ESTIMATES` | Estimates part below 50 (3+ measured) | LOW |
| `NOT_ENOUGH_DATA` | fewer than 3 completed | LOW |

"Needs attention" = that grade **or** any HIGH flag.

## Performance against workload

| | Not overloaded | Overloaded |
| --- | --- | --- |
| **Score ≥ 70** | `STAR` (strong, has room) | `BURNOUT_RISK` |
| **Score < 70** | `COACHING` | `REBALANCE` (move work away) |

## API

All take `days` (7–730, default 90).

| Method | Path | Access |
| --- | --- | --- |
| GET | `/api/performance?days&departmentId` | Admin: `{ period, weights, summary, employees[] }`, best first |
| GET | `/api/performance/me` | The signed-in employee: `{ period, weights, employee, teamAverage, weeklyTrend[], tasks[], reviews[] }` |
| GET | `/api/performance/employees/:id` | Admin, or that employee |

Rating: `PATCH /api/tasks/:id/status` accepts `rating` (1–5) only on an admin's `REVIEW → COMPLETED`; it is optional. `GET /api/tasks/:id` returns `latestReview`. The rating field is on the task page; approving from the Kanban board stores no rating.

## Demo data

[`seedHistory.js`](../../backend/src/config/seedHistory.js) adds 33 delivered tasks in an archived project, all assigned more than 30 days before seeding, so open work and the allocation engine's results are unchanged. An existing database gets the new table by migration but not this history: run `npm run db:reset` to load it.

## Limits

- Leave and holidays are not known, so they lower Consistency and Output.
- Output depends on the quality of task estimates, and is relative to the current team.
- Ratings come from one person per approval and can carry bias.
