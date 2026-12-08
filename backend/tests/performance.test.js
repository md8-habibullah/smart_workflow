import { ACCOUNTS, api, futureDate, login } from './helpers.js';
import * as S from '../src/services/performanceScoring.js';

const task = (over = {}) => ({
  latenessHours: -1,
  reworkCount: 0,
  rating: null,
  estimatedHours: 10,
  loggedHours: 10,
  shared: false,
  priority: 'MEDIUM',
  ...over
});

describe('performance scoring core', () => {
  it('scores delivery: on time 100, late less, open overdue work costs more', () => {
    expect(S.deliveryScore([task(), task()])).toBe(100);
    expect(S.deliveryScore([task({ latenessHours: 48 })])).toBe(40);
    expect(S.deliveryScore([task()], 2)).toBe(80);
    expect(S.deliveryScore([], 1)).toBe(75);
    expect(S.deliveryScore([])).toBeNull();
  });

  it('blends first-pass approvals with manager ratings', () => {
    expect(S.qualityScore([task(), task({ reworkCount: 1 })])).toBe(50);
    expect(S.qualityScore([task({ rating: 5 }), task({ reworkCount: 1, rating: 3 })])).toBe(62.5);
  });

  it('measures estimate accuracy and skips shared tasks', () => {
    expect(S.accuracyScores([task(), task({ loggedHours: 20 }), task({ loggedHours: 5 })])).toEqual([100, 0, 0]);
    expect(S.accuracyScores([task({ shared: true }), task({ loggedHours: 0 })])).toEqual([]);
  });

  it('re-normalises weights when a component has no data', () => {
    expect(S.combine({ delivery: 80, quality: 80, output: 80, accuracy: null, consistency: 80 })).toBeCloseTo(80);
  });

  it('maps scores to grades and quadrants', () => {
    expect([90, 70, 55, 54.9, null].map(S.gradeFor)).toEqual(['EXCELLENT', 'GOOD', 'FAIR', 'NEEDS_ATTENTION', 'NOT_ENOUGH_DATA']);
    expect(S.quadrantFor(80, false)).toBe('STAR');
    expect(S.quadrantFor(80, true)).toBe('BURNOUT_RISK');
    expect(S.quadrantFor(40, false)).toBe('COACHING');
    expect(S.quadrantFor(40, true)).toBe('REBALANCE');
    expect(S.quadrantFor(null, true)).toBeNull();
  });

  it('counts weekdays only', () => {
    // Monday 5 January 2026 to Sunday 11 January 2026
    expect(S.workingDaysBetween(Date.UTC(2026, 0, 5), Date.UTC(2026, 0, 11))).toBe(5);
  });
});

describe('performance API', () => {
  let admin;
  let john;
  let alex;

  beforeAll(async () => {
    admin = await login(ACCOUNTS.admin);
    john = await login(ACCOUNTS.john);
    alex = await login(ACCOUNTS.alex);
  });

  it('ranks the team with reasons for the weak performer', async () => {
    const res = await api(admin).get('/performance');
    expect(res.statusCode).toBe(200);
    const { employees, summary, period } = res.body.data;
    expect(period.days).toBe(90);
    expect(summary.employees).toBe(employees.length);
    const scored = employees.filter((e) => e.score !== null);
    expect(scored.map((e) => e.rank)).toEqual(scored.map((_, i) => i + 1));
    expect([...scored].sort((a, b) => b.score - a.score)).toEqual(scored);
    expect(employees[0].fullName).toBe('John Doe');
    const weak = employees.find((e) => e.fullName === 'Alex Jones');
    expect(weak.grade).toBe('NEEDS_ATTENTION');
    expect(weak.flags.map((f) => f.code)).toEqual(expect.arrayContaining(['LOW_ON_TIME', 'REWORK', 'LOW_RATING']));
    expect(weak.trend).toBeLessThan(0);
    const unknown = employees.at(-1);
    expect(unknown).toMatchObject({ fullName: 'Tanvir Ahmed', grade: 'NOT_ENOUGH_DATA', score: null, rank: null });
  });

  it('filters by department and validates the period', async () => {
    const res = await api(admin).get('/performance?departmentId=3');
    expect(res.body.data.employees.map((e) => e.fullName)).toEqual(['Rahim Uddin']);
    expect(res.body.data.employees[0].rank).toBe(1);
    expect((await api(admin).get('/performance?days=3')).statusCode).toBe(400);
    expect((await api(admin).get('/performance?days=abc')).statusCode).toBe(400);
  });

  it('lets employees see only their own performance', async () => {
    const me = await api(john).get('/performance/me');
    expect(me.statusCode).toBe(200);
    expect(me.body.data.employee.employeeId).toBe(3);
    expect(me.body.data.weeklyTrend).toHaveLength(12);
    expect(me.body.data.tasks.length).toBeGreaterThanOrEqual(3);
    expect(me.body.data.reviews.length).toBeGreaterThan(0);
    expect((await api(john).get('/performance/employees/3')).statusCode).toBe(200);
    expect((await api(john).get('/performance/employees/5')).statusCode).toBe(403);
    expect((await api(john).get('/performance')).statusCode).toBe(403);
    expect((await api().get('/performance/me')).statusCode).toBe(401);
    expect((await api(admin).get('/performance/employees/999')).statusCode).toBe(404);
    expect((await api(admin).get('/performance/me')).statusCode).toBe(404);
  });

  it('stores a manager rating on approval and nowhere else', async () => {
    const created = await api(admin).post('/tasks', {
      title: 'Rated task',
      projectId: 1,
      priority: 'MEDIUM',
      estimatedHours: 4,
      deadline: futureDate(5),
      requiredSkills: []
    });
    const { id } = created.body.data;
    await api(admin).post(`/tasks/${id}/assign`, { employeeId: 3 });
    expect((await api(john).patch(`/tasks/${id}/status`, { status: 'IN_PROGRESS', rating: 5 })).statusCode).toBe(400);
    await api(john).patch(`/tasks/${id}/status`, { status: 'IN_PROGRESS' });
    await api(john).patch(`/tasks/${id}/status`, { status: 'REVIEW' });
    expect((await api(john).patch(`/tasks/${id}/status`, { status: 'COMPLETED', rating: 5 })).statusCode).toBe(403);
    expect((await api(admin).patch(`/tasks/${id}/status`, { status: 'COMPLETED', rating: 6 })).statusCode).toBe(400);
    const approved = await api(admin).patch(`/tasks/${id}/status`, { status: 'COMPLETED', rating: 4, note: 'Neat' });
    expect(approved.statusCode).toBe(200);

    const detail = await api(john).get(`/tasks/${id}`);
    expect(detail.body.data.latestReview).toMatchObject({ rating: 4, note: 'Neat' });
    const me = await api(john).get('/performance/me?days=7');
    expect(me.body.data.reviews[0]).toMatchObject({ taskId: id, rating: 4 });
    // Another employee has no access to the task at all.
    expect((await api(alex).get(`/tasks/${id}`)).statusCode).toBe(403);
  });
});
