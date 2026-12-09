import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTeamAlerts, reconcileAlertRows } from './alerts.js';
import { alertSettingsForCourse, DEFAULT_ALERT_SETTINGS, parseAlertSettings } from './alertSettings.js';
import { contributionIndex, type CategoryWeights } from './contribution.js';
import { categoryResolver } from './fileLabels.js';

const instant = (value: string) => ({ epochMilliseconds: Date.parse(value) });

test('buildTeamAlerts derives inactivity and Monday deadline activity from commit timestamps', () => {
  const alerts = buildTeamAlerts(
    [
      { userID: 1, displayName: 'Ada Lovelace' },
      { userID: 2, displayName: '@grace' },
      { userID: 3, displayName: 'Linus Torvalds' },
      { userID: 4, displayName: 'Student 4' },
    ],
    [
      { commitHash: 'old', studentID: 1, dateTime: instant('2026-11-03T12:00:00Z'), isMerge: 0 },
      { commitHash: 'merge', studentID: 2, dateTime: instant('2026-11-09T20:00:00Z'), isMerge: 1 },
      { commitHash: 'commit', studentID: 2, dateTime: instant('2026-11-09T12:00:00Z'), isMerge: 0 },
      { commitHash: 'sunday', studentID: 3, dateTime: instant('2026-11-08T12:00:00Z'), isMerge: 0 },
    ],
    { nowMs: Date.parse('2026-11-10T12:00:00Z') },
  );

  assert.deepEqual(alerts, [
    {
      type: 'inactivity',
      studentID: 1,
      commitHash: 'old',
      daysInactive: 7,
      severity: 'medium',
      detail: 'No commits in 7 days',
      message: 'Ada Lovelace - no commits in 7 days',
    },
    {
      type: 'deadline',
      studentID: 2,
      commitHash: 'merge',
      commitCount: 2,
      mergeCount: 1,
      severity: 'low',
      detail: '2 commits made on a Monday deadline, including 1 merge',
      message: '@grace - 2 commits made on a Monday deadline, including 1 merge',
    },
  ]);
});

test('buildTeamAlerts ignores future timestamps, sub-threshold inactivity, and members without commits', () => {
  const alerts = buildTeamAlerts(
    [
      { userID: 1, displayName: 'Recent Member' },
      { userID: 2, displayName: 'Future Member' },
      { userID: 3, displayName: 'No Commits' },
    ],
    [
      { commitHash: 'recent', studentID: 1, dateTime: instant('2026-11-03T12:00:01Z'), isMerge: 0 },
      { commitHash: 'future', studentID: 2, dateTime: instant('2026-11-11T12:00:00Z'), isMerge: 0 },
    ],
    { nowMs: Date.parse('2026-11-10T12:00:00Z') },
  );

  assert.deepEqual(alerts, []);
});

test('inactivity keeps its row across refreshes, archives on recovery, and can recur', () => {
  const students = [{ userID: 7, displayName: 'Ada' }];
  const firstCommit = { commitHash: 'first', studentID: 7, dateTime: instant('2026-11-03T12:00:00Z'), isMerge: 0 };
  const recoveryCommit = { ...firstCommit, commitHash: 'recent', dateTime: instant('2026-11-18T12:00:00Z') };
  const first = buildTeamAlerts(students, [firstCommit], { nowMs: Date.parse('2026-11-10T12:00:00Z') });
  const initial = reconcileAlertRows([], first, [firstCommit]);
  assert.deepEqual(initial.create, [
    { alertType: 'inactivity', alertStatus: 'active', commitHash: 'first', studentID: 7 },
  ]);
  const stored = initial.create.map((row) => ({ ...row, alertID: 42 }));

  const prolonged = buildTeamAlerts(students, [firstCommit], { nowMs: Date.parse('2026-11-17T12:00:00Z') });
  assert.equal(prolonged[0]?.severity, 'high');
  assert.deepEqual(reconcileAlertRows(stored, prolonged, [firstCommit]), { archive: [], update: [], create: [], archivedAlerts: [] });

  const recovered = buildTeamAlerts(students, [firstCommit, recoveryCommit], { nowMs: Date.parse('2026-11-19T12:00:00Z') });
  const resolved = reconcileAlertRows(stored, recovered, [firstCommit, recoveryCommit]);
  assert.deepEqual(resolved.archive, [42]);
  assert.deepEqual(resolved.archivedAlerts, [
    { alertID: 42, studentID: 7, commitHash: 'first', detail: 'Commit inactivity', evidenceAt: '2026-11-03T12:00:00.000Z' },
  ]);

  const recurrence = buildTeamAlerts(students, [firstCommit, recoveryCommit], { nowMs: Date.parse('2026-11-25T12:00:00Z') });
  const archived = stored.map((row) => ({ ...row, alertStatus: 'archived' }));
  const next = reconcileAlertRows(archived, recurrence, [firstCommit, recoveryCommit]);
  assert.deepEqual(next.create, [
    { alertType: 'inactivity', alertStatus: 'active', commitHash: 'recent', studentID: 7 },
  ]);
  assert.deepEqual(next.archive, []);
  assert.deepEqual(next.archivedAlerts, resolved.archivedAlerts);
  // A refresh that misses the recovery can still tell this is a different gap.
  assert.deepEqual(reconcileAlertRows(stored, recurrence, [firstCommit, recoveryCommit]), { ...next, archive: [42] });

  const backfilled = { ...firstCommit, commitHash: 'backfilled', dateTime: instant('2026-11-04T12:00:00Z') };
  const revised = reconcileAlertRows(stored, recurrence, [firstCommit, backfilled, recoveryCommit]);
  assert.deepEqual(revised, { archive: [], update: [{ alertID: 42, commitHash: 'recent' }], create: [], archivedAlerts: [] });
});

test('course settings change inactivity and count commits on each occurrence of the chosen local weekday', () => {
  const settings = { inactivityDays: 2, deadlineWeekday: 7, deadlineTimeZone: 'America/New_York' };
  assert.deepEqual(alertSettingsForCourse({ ...settings, deadlineWeekday: null, deadlineDate: '2026-11-01' }), settings);
  assert.deepEqual(alertSettingsForCourse({ ...DEFAULT_ALERT_SETTINGS, deadlineWeekday: null, deadlineDate: null }), DEFAULT_ALERT_SETTINGS);
  assert.deepEqual(parseAlertSettings(settings), { settings });
  assert.deepEqual(parseAlertSettings(DEFAULT_ALERT_SETTINGS), { settings: DEFAULT_ALERT_SETTINGS });
  for (const invalid of [
    { inactivityDays: 0 },
    { inactivityDays: 1.5 },
    { deadlineWeekday: 0 },
    { deadlineWeekday: 8 },
    { deadlineWeekday: 'Sunday' },
    { deadlineTimeZone: 'Invalid/Zone' },
  ]) {
    assert.ok('error' in parseAlertSettings({ ...settings, ...invalid }));
  }

  // Daylight saving ends on this date, making the local date 25 hours long.
  const stamps = [
    ['before', '2026-11-01T03:59:59Z'],
    ['start', '2026-11-01T04:00:00Z'],
    ['last', '2026-11-02T04:59:59Z'],
    ['after', '2026-11-02T05:00:00Z'],
    ['next', '2026-11-08T05:00:00Z'],
  ];
  const commits = stamps.map(([commitHash, dateTime]) => ({
    commitHash, studentID: 1, dateTime: instant(dateTime), isMerge: 0,
  }));
  const students = [{ userID: 1, displayName: 'Ada' }];
  const nowMs = Date.parse('2026-11-04T05:00:00Z');
  const alerts = buildTeamAlerts(students, commits, { nowMs, settings });
  assert.deepEqual(alerts.map(({ type, commitHash, detail }) => ({ type, commitHash, detail })), [
    { type: 'inactivity', commitHash: 'after', detail: 'No commits in 2 days' },
    { type: 'deadline', commitHash: 'last', detail: '2 commits made on a Sunday deadline' },
  ]);
  const stricter = buildTeamAlerts(students, commits, { nowMs, settings: { ...settings, inactivityDays: 3 } });
  assert.deepEqual(stricter.map((alert) => alert.type), ['deadline']);
  // At the start of the next Sunday, last week's late commits belong to a separate deadline.
  const nextWeek = buildTeamAlerts(students, commits, { nowMs: Date.parse('2026-11-08T05:00:00Z'), settings });
  assert.deepEqual(nextWeek.map(({ type, commitHash, detail }) => ({ type, commitHash, detail })), [
    { type: 'deadline', commitHash: 'next', detail: '1 commit made on a Sunday deadline' },
  ]);
  const changes = reconcileAlertRows([
    { alertID: 42, alertType: 'deadline', alertStatus: 'active', studentID: 1, commitHash: 'last' },
  ], nextWeek, commits, settings);
  assert.deepEqual(changes.archive, [42]);
  assert.ok(changes.create.some((alert) => alert.alertType === 'deadline' && alert.commitHash === 'next'));
});

test('old Monday activity expires, while a new evidence commit keeps an ongoing contribution alert active', () => {
  const monday = { commitHash: 'monday', studentID: 1, dateTime: instant('2026-11-09T12:00:00Z'), isMerge: 0 };
  const recent = { ...monday, commitHash: 'recent', dateTime: instant('2026-11-15T12:00:00Z') };
  const alerts = buildTeamAlerts([{ userID: 1, displayName: 'Ada' }], [monday, recent], {
    nowMs: Date.parse('2026-11-16T12:00:00Z'),
  });
  assert.deepEqual(alerts, []);
  const contribution = gradeAlerts().filter((alert) => alert.studentID === 2);
  const changes = reconcileAlertRows([
    { alertID: 1, alertType: 'deadline', alertStatus: 'active', studentID: 1, commitHash: 'monday' },
    { alertID: 2, alertType: 'below-team-average', alertStatus: 'active', studentID: 2, commitHash: 'old-evidence' },
    { alertID: 3, alertType: 'manual-review', alertStatus: 'active', studentID: 2, commitHash: 'old-evidence' },
  ], contribution, [monday, recent, ...gradingCommits]);
  assert.deepEqual(changes.archive, [1]);
  assert.deepEqual(changes.update, [{ alertID: 2, commitHash: 'frontend' }]);
  assert.deepEqual(changes.create, []);
});

const gradingMembers = ['Backend specialist', 'Frontend specialist', 'Styling only', 'No commits']
  .map((displayName, index) => ({ userID: index + 1, displayName }));
const gradingDate = instant('2026-11-10T12:00:00Z');
const gradingCommits = [
  { commitHash: 'backend', studentID: 1, dateTime: gradingDate, isMerge: 0 },
  { commitHash: 'frontend', studentID: 2, dateTime: instant('2026-11-10T11:00:00Z'), isMerge: 0 },
  { commitHash: 'styling', studentID: 3, dateTime: gradingDate, isMerge: 0 },
];
const gradingChanges = [
  { commitHash: 'backend', filePath: 'db/schema.sql', additions: 200, deletions: 0 },
  { commitHash: 'backend', filePath: 'api/routes.js', additions: 200, deletions: 0 },
  { commitHash: 'frontend', filePath: 'ui/view.jsx', additions: 150, deletions: 0 },
  { commitHash: 'styling', filePath: 'styles/theme.css', additions: 200, deletions: 0 },
];
const gradingLabels = [
  { path: 'db', category: 'Database' },
  { path: 'api', category: 'Routes/Endpoints' },
  { path: 'ui', category: 'Templates/Components' },
  { path: 'styles', category: 'Styling' },
];

function gradeAlerts(fileChanges = gradingChanges, labels = gradingLabels, weights?: CategoryWeights) {
  const contribution = contributionIndex({
    members: gradingMembers,
    commits: gradingCommits,
    fileChanges,
    resolve: categoryResolver([], labels),
    weights,
  });
  return buildTeamAlerts(gradingMembers, gradingCommits, { contribution, nowMs: gradingDate.epochMilliseconds });
}

test('grading alerts follow the FSI colors and credit core specialists, including a quiet member', () => {
  const alerts = gradeAlerts();
  assert.deepEqual(alerts.map(({ type, studentID }) => [type, studentID]), [
    ['below-team-average', 2],
    ['below-team-average', 3],
    ['insufficient-core-work', 3],
    ['below-team-average', 4],
    ['insufficient-core-work', 4],
  ]);
  const frontend = alerts.find((alert) => alert.studentID === 2);
  assert.equal(frontend?.type === 'below-team-average' && frontend.level, 'red');
  assert.deepEqual(reconcileAlertRows([], alerts, gradingCommits).create.filter((row) => row.studentID === 4), [
    { alertType: 'below-team-average', studentID: 4, commitHash: 'backend', alertStatus: 'active' },
    { alertType: 'insufficient-core-work', studentID: 4, commitHash: 'backend', alertStatus: 'active' },
  ]);
});

test('grading alerts respond to changed weights and labels, and skip gray scores', () => {
  const weights = { Database: 25, 'Routes/Endpoints': 25, 'Templates/Components': 15, Styling: 35 };
  const yellow = gradeAlerts(gradingChanges, gradingLabels, weights)
    .find((alert) => alert.studentID === 1 && alert.type === 'below-team-average');
  assert.equal(yellow?.type === 'below-team-average' && yellow.level, 'yellow');
  assert.equal(gradeAlerts(gradingChanges, gradingLabels, weights)
    .some((alert) => alert.studentID === 3 && alert.type === 'insufficient-core-work'), false);
  assert.equal(gradeAlerts(gradingChanges, gradingLabels.filter(({ path }) => path === 'styles')).length, 0);
});

test('tiny work in a high-weight category does not bypass a severe core-work shortfall', () => {
  const alerts = gradeAlerts([
    ...gradingChanges,
    { commitHash: 'styling', filePath: 'forms/tiny.jsx', additions: 1, deletions: 0 },
  ], [
    ...gradingLabels,
    { path: 'forms', category: 'Forms' },
  ], { Database: 25, 'Routes/Endpoints': 25, 'Templates/Components': 15, Forms: 30, Styling: 5 });
  assert.equal(alerts.some((alert) => alert.studentID === 3 && alert.type === 'insufficient-core-work'), true);
});
