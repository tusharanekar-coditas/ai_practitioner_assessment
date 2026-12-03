import { z } from 'zod';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date written `YYYY-MM-DD` (`2026-02-30` and `2027-02-29` are not). */
export function isCalendarDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** A calendar date without time or timezone, `YYYY-MM-DD` (CONTEXT.md section 6.3, plan A6). */
export const calendarDateSchema = z.string().refine(isCalendarDate, 'Use a date like 2026-12-03');

/** `'2026-12-03'` to a `Date` at 00:00Z, the value Prisma stores in a Postgres `date` column. */
export function toDbDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** The `Date` Prisma returns for a `date` column, back to `YYYY-MM-DD`. Always UTC, so the viewer's timezone never shifts it. */
export function fromDbDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}
