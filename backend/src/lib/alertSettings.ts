import { Temporal } from 'temporal-polyfill';

export type AlertSettings = {
  inactivityDays: number;
  deadlineWeekday: number;
  deadlineTimeZone: string | null;
};

export const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  inactivityDays: 7,
  deadlineWeekday: 1,
  deadlineTimeZone: null,
};

export function alertSettingsForCourse(
  course: Omit<AlertSettings, 'deadlineWeekday'> & { deadlineDate: string | null; deadlineWeekday: number | null },
): AlertSettings {
  return {
    inactivityDays: course.inactivityDays,
    // Preserve the weekday of courses saved before deadlines became weekly.
    deadlineWeekday: course.deadlineWeekday ?? (course.deadlineDate
      ? Temporal.PlainDate.from(course.deadlineDate).dayOfWeek
      : DEFAULT_ALERT_SETTINGS.deadlineWeekday),
    deadlineTimeZone: course.deadlineTimeZone,
  };
}

export function parseAlertSettings(body: unknown): { settings: AlertSettings } | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Send the inactivity threshold and deadline settings.' };
  }
  const inactivityDays: unknown = Reflect.get(body, 'inactivityDays');
  const deadlineWeekday: unknown = Reflect.get(body, 'deadlineWeekday');
  const deadlineTimeZone: unknown = Reflect.get(body, 'deadlineTimeZone');
  if (typeof inactivityDays !== 'number' || !Number.isInteger(inactivityDays)
    || inactivityDays < 1 || inactivityDays > 2_147_483_647) {
    return { error: 'Enter a positive whole number of days within the supported range.' };
  }
  if (typeof deadlineWeekday !== 'number' || !Number.isInteger(deadlineWeekday)
    || deadlineWeekday < 1 || deadlineWeekday > 7) {
    return { error: 'Choose a valid deadline weekday.' };
  }
  if (deadlineTimeZone !== null && (typeof deadlineTimeZone !== 'string' || /^[+-]/.test(deadlineTimeZone))) {
    return { error: 'Enter a valid deadline time zone.' };
  }
  try {
    new Intl.DateTimeFormat('en', { timeZone: deadlineTimeZone ?? 'UTC' });
  } catch {
    return { error: 'Enter a valid deadline time zone.' };
  }
  return { settings: { inactivityDays, deadlineWeekday, deadlineTimeZone } };
}
