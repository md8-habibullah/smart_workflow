# Employee Performance: Questions and Answers

Reference: [docs/ai/PERFORMANCE.md](../ai/PERFORMANCE.md).

**1. [Basic] What does the Performance page add?**
Allocation decides who gets work; this shows how the work went: a 0–100 score per employee, ranking, reasons for weak results, workload, and a trend.

**2. [Basic] What makes up the score?**
Delivery 30%, Quality 25%, Output 20%, Estimate accuracy 15%, Consistency 10%.

**3. [Basic] Where does the data come from?**
Data the system already records (deadlines, completion times, work logs, status history, assignments) plus one new table, `task_reviews`, for the manager's 1–5 rating.

**4. [Intermediate] Why not just count completed tasks?**
It rewards small, easy tasks. Output is weighted by estimated hours and priority and divided by available time; delivery and quality count for more than volume.

**5. [Intermediate] What happens to a new employee?**
Under 3 completed tasks there is no score and no rank, only "Not enough data". A low number from one task would be unfair.

**6. [Intermediate] How is rework detected?**
A `STATUS_CHANGED` history row `REVIEW → IN_PROGRESS` after that person's assignment started.

**7. [Intermediate] Can an employee see others' scores?**
No. The API returns 403 for another employee's id and for the team endpoint. Hiding it in the UI alone would not be security.

**8. [Hard] Is it fair to call someone a bad performer from this?**
The system never does. It says "Needs attention" and lists the facts, for example "only 1 of 5 tasks on time". The manager decides.

**9. [Hard] Can the score be gamed?**
Partly. Padding estimates raises Output but lowers estimate accuracy if the hours are not logged; logging fake hours hurts accuracy too. Admins write the estimates, which limits it.

**10. [Hard] Why does the score not affect allocation?**
It would create a loop: low scorers get less work, so they cannot improve their score. Allocation stays based on skills, deadlines, workload, focus and fairness.

**11. [Hard] Why a separate pure module?**
`performanceScoring.js` imports nothing, so every formula is unit-tested without a server or database, like `allocationScoring.js`.

**12. [Hard] Main limitations?**
No leave or holiday calendar, dependence on estimate quality, and possible rating bias.
