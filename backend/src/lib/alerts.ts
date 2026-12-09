import { Temporal } from 'temporal-polyfill';
import { DEFAULT_ALERT_SETTINGS, type AlertSettings } from './alertSettings.js';
import { MIN_TEAM_LINES, THRESHOLDS, type MemberContribution, type TeamContribution } from './contribution.js';
import { FILE_CATEGORIES } from './fileLabels.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MIN_CORE_WEIGHT = Math.floor(100 / FILE_CATEGORIES.length);

interface StudentRow {
  userID: number;
  displayName: string;
}

interface CommitRow {
  commitHash: string;
  studentID: number;
  dateTime: { epochMilliseconds: number };
  isMerge: number;
}

type AlertDetails =
  | {
      type: 'inactivity';
      daysInactive: number;
    }
  | {
      type: 'deadline';
      commitCount: number;
      mergeCount: number;
    }
  | {
      type: 'below-team-average';
      index: number;
      level: 'yellow' | 'red';
    }
  | {
      type: 'insufficient-core-work';
      coreIndex: number;
    };

type AlertSignal = AlertDetails & {
  studentID: number;
  commitHash: string;
  detail: string;
  severity: 'high' | 'medium' | 'low';
};
export type TeamAlert = AlertSignal & { message: string };

const ARCHIVED_ALERT_DETAILS = {
  inactivity: 'Commit inactivity',
  deadline: 'Commits on a deadline date',
  'below-team-average': 'Fair Share Index below the team average',
  'insufficient-core-work': 'Insufficient work in higher-weight contribution categories',
} satisfies Record<TeamAlert['type'], string>;

function activeAlertRows(alerts: readonly TeamAlert[]) {
  return alerts.map(({ type: alertType, studentID, commitHash }) => ({
    alertType,
    alertStatus: 'active',
    commitHash,
    studentID,
  }));
}

type StoredAlert = Omit<ReturnType<typeof activeAlertRows>[number], 'alertType'> & { alertID: number; alertType: string };

function localDate(timeMs: number, timeZone: string) {
  return Temporal.Instant.fromEpochMilliseconds(timeMs).toZonedDateTimeISO(timeZone).toPlainDate();
}

function deadlineWindow({ deadlineWeekday, deadlineTimeZone }: AlertSettings, nowMs: number) {
  const timeZone = deadlineTimeZone ?? 'UTC';
  const today = localDate(nowMs, timeZone);
  const date = today.subtract({ days: (today.dayOfWeek - deadlineWeekday + 7) % 7 });
  return {
    start: date.toZonedDateTime(timeZone).epochMilliseconds,
    end: date.add({ days: 1 }).toZonedDateTime(timeZone).epochMilliseconds,
  };
}

export function reconcileAlertRows(
  stored: readonly StoredAlert[],
  alerts: readonly TeamAlert[],
  commits: readonly CommitRow[],
  settings = DEFAULT_ALERT_SETTINGS,
) {
  const key = (row: Pick<StoredAlert, 'studentID' | 'alertType'>) => `${row.studentID}:${row.alertType}`;
  const pending = new Map(activeAlertRows(alerts).map((row) => [key(row), row]));
  const commitTimes = new Map(commits.map((commit) => [commit.commitHash, commit.dateTime.epochMilliseconds]));
  const archive: number[] = [];
  const update: { alertID: number; commitHash: string }[] = [];
  const archivedAlerts = [];
  const inactivityMs = settings.inactivityDays * DAY_MS;
  const timeZone = settings.deadlineTimeZone ?? 'UTC';

  for (const row of stored) {
    const type = Object.keys(ARCHIVED_ALERT_DETAILS).find((type): type is TeamAlert['type'] => type === row.alertType);
    if (!type || (row.alertStatus !== 'active' && row.alertStatus !== 'archived')) continue;
    const evidenceTime = commitTimes.get(row.commitHash);

    if (row.alertStatus === 'active') {
      const current = pending.get(key(row));
      const currentTime = current && commitTimes.get(current.commitHash);
      // A backfilled commit inside the original window changes its evidence without proving a separate gap.
      const newGap = type === 'inactivity' && evidenceTime !== undefined && currentTime !== undefined
        && currentTime >= evidenceTime + inactivityMs
        && !commits.some((commit) => commit.studentID === row.studentID
          && commit.dateTime.epochMilliseconds > evidenceTime
          && commit.dateTime.epochMilliseconds < evidenceTime + inactivityMs);
      const newDeadline = type === 'deadline' && evidenceTime !== undefined && currentTime !== undefined
        && evidenceTime !== currentTime
        && !localDate(evidenceTime, timeZone).equals(localDate(currentTime, timeZone));
      if (current && !newGap && !newDeadline) {
        pending.delete(key(row));
        if (row.commitHash !== current.commitHash) update.push({ alertID: row.alertID, commitHash: current.commitHash });
        continue;
      }
      archive.push(row.alertID);
    }

    archivedAlerts.push({
      alertID: row.alertID,
      studentID: row.studentID,
      commitHash: row.commitHash,
      detail: ARCHIVED_ALERT_DETAILS[type],
      evidenceAt: evidenceTime === undefined ? null : new Date(evidenceTime).toISOString(),
    });
  }

  return { archive, update, create: [...pending.values()], archivedAlerts };
}

function contributionAlerts(
  student: StudentRow,
  member: MemberContribution,
  teamSize: number,
  commitHash: string,
): AlertSignal[] {
  if (member.level === 'gray' || member.index === null) return [];

  const alerts: AlertSignal[] = [];
  const evidence = { studentID: student.userID, commitHash };
  if (member.level === 'yellow' || member.level === 'red') {
    alerts.push({
      ...evidence,
      type: 'below-team-average',
      index: member.index,
      level: member.level,
      severity: member.level === 'red' ? 'high' : 'medium',
      detail: `Below team average (Fair Share Index: ${member.index.toFixed(2)})`,
    });
  }

  const core = member.categories.filter((category) => category.included && category.weight >= MIN_CORE_WEIGHT);
  const coreLines = core.reduce((sum, category) => sum + category.teamEffort, 0);
  if (coreLines < MIN_TEAM_LINES) return alerts;

  // Credit specialists who do their share in one core category with enough work to judge.
  const hasSpecialty = core.some((category) =>
    category.teamEffort >= MIN_TEAM_LINES && category.index >= THRESHOLDS.green,
  );
  const teamWork = core.reduce((sum, category) => sum + category.teamEffort * category.weight, 0);
  const memberWork = core.reduce((sum, category) => sum + category.effort * category.weight, 0);
  const coreIndex = teamSize * memberWork / teamWork;
  if (!hasSpecialty && coreIndex < THRESHOLDS.yellow) {
    alerts.push({
      ...evidence,
      type: 'insufficient-core-work',
      coreIndex,
      severity: 'high',
      detail: 'Insufficient work in higher-weight contribution categories',
    });
  }
  return alerts;
}

export function buildTeamAlerts(
  students: StudentRow[],
  commits: CommitRow[],
  { nowMs = Date.now(), contribution, settings = DEFAULT_ALERT_SETTINGS }:
    { nowMs?: number; contribution?: TeamContribution; settings?: AlertSettings } = {},
): TeamAlert[] {
  const commitsByStudent = new Map<number, CommitRow[]>();
  let latestTeamCommit: CommitRow | undefined;
  for (const commit of commits) {
    if (commit.dateTime.epochMilliseconds > nowMs) continue;
    const studentCommits = commitsByStudent.get(commit.studentID) ?? [];
    studentCommits.push(commit);
    commitsByStudent.set(commit.studentID, studentCommits);
    if (!commit.isMerge && (!latestTeamCommit || commit.dateTime.epochMilliseconds > latestTeamCommit.dateTime.epochMilliseconds)) {
      latestTeamCommit = commit;
    }
  }

  const alerts: AlertSignal[] = [];
  const deadline = deadlineWindow(settings, nowMs);
  const weekday = WEEKDAYS[settings.deadlineWeekday - 1];
  for (const student of students) {
    const studentCommits = commitsByStudent.get(student.userID) ?? [];
    const latest = studentCommits.reduce<CommitRow | undefined>((newest, commit) =>
      !newest || commit.dateTime.epochMilliseconds > newest.dateTime.epochMilliseconds ? commit : newest,
      undefined,
    );
    // For a member without commits, the required foreign key points to evidence of the team's work.
    const evidence = latest ?? latestTeamCommit;
    const score = contribution?.members.get(student.userID);
    if (score && evidence) {
      alerts.push(...contributionAlerts(student, score, students.length, evidence.commitHash));
    }
    if (!latest) continue;
    const daysInactive = Math.floor((nowMs - latest.dateTime.epochMilliseconds) / DAY_MS);
    if (daysInactive >= settings.inactivityDays) {
      alerts.push({
        type: 'inactivity',
        studentID: student.userID,
        commitHash: latest.commitHash,
        daysInactive,
        severity: daysInactive >= settings.inactivityDays * 2 ? 'high' : 'medium',
        detail: `No commits in ${daysInactive} days`,
      });
    }

    const deadlineCommits = studentCommits.filter((commit) => {
      const time = commit.dateTime.epochMilliseconds;
      return time >= deadline.start && time < deadline.end;
    });
    if (deadlineCommits.length === 0) continue;

    const latestDeadlineCommit = deadlineCommits.reduce((newest, commit) =>
      commit.dateTime.epochMilliseconds > newest.dateTime.epochMilliseconds ? commit : newest
    );
    const mergeCount = deadlineCommits.filter((commit) => commit.isMerge > 0).length;
    const commitWord = deadlineCommits.length === 1 ? 'commit' : 'commits';
    const mergeDetail = mergeCount === 0
      ? ''
      : `, including ${mergeCount} ${mergeCount === 1 ? 'merge' : 'merges'}`;
    alerts.push({
      type: 'deadline',
      studentID: student.userID,
      commitHash: latestDeadlineCommit.commitHash,
      commitCount: deadlineCommits.length,
      mergeCount,
      severity: 'low',
      detail: `${deadlineCommits.length} ${commitWord} made on a ${weekday} deadline${mergeDetail}`,
    });
  }

  const names = new Map(students.map((student) => [student.userID, student.displayName]));
  return alerts.map((alert) => ({
    ...alert,
    message: `${names.get(alert.studentID)} - ${alert.detail.charAt(0).toLowerCase()}${alert.detail.slice(1)}`,
  }));
}
