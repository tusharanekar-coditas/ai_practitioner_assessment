import { describe, expect, it } from 'vitest';
import {
  ACTION_TRANSITIONS,
  ActionStatus,
  ActionType,
  allowedNextActionStatuses,
  calendarDateSchema,
  canTransition,
  fromDbDate,
  isCalendarDate,
  isOpenAction,
  isOverdue,
  toDbDate,
} from '../index.js';

const ALL = Object.values(ActionStatus);

describe('enums', () => {
  it('TC-1.1-01 exports the status and type values', () => {
    expect(Object.values(ActionStatus)).toEqual(['OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED']);
    expect(Object.values(ActionType)).toEqual(['MITIGATION', 'FOLLOW_UP']);
  });
});

describe('canTransition', () => {
  it('TC-1.1-02 is true for exactly the eight pairs of spec section 4.2', () => {
    const allowed = new Set([
      'OPEN>IN_PROGRESS',
      'OPEN>DONE',
      'OPEN>CANCELLED',
      'IN_PROGRESS>DONE',
      'IN_PROGRESS>CANCELLED',
      'IN_PROGRESS>OPEN',
      'DONE>OPEN',
      'CANCELLED>OPEN',
    ]);
    let pairs = 0;
    for (const from of ALL) {
      for (const to of ALL) {
        pairs += 1;
        expect(canTransition(from, to), `${from} -> ${to}`).toBe(allowed.has(`${from}>${to}`));
      }
    }
    expect(pairs).toBe(16);
  });

  it('TC-1.1-03 lists the next statuses of each status in menu order', () => {
    expect(allowedNextActionStatuses('OPEN')).toEqual(['IN_PROGRESS', 'DONE', 'CANCELLED']);
    expect(allowedNextActionStatuses('IN_PROGRESS')).toEqual(['OPEN', 'DONE', 'CANCELLED']);
    expect(allowedNextActionStatuses('DONE')).toEqual(['OPEN']);
    expect(allowedNextActionStatuses('CANCELLED')).toEqual(['OPEN']);
  });

  it('returns a copy, so callers cannot change the table', () => {
    allowedNextActionStatuses('OPEN').push('DONE');
    expect(ACTION_TRANSITIONS.OPEN).toEqual(['IN_PROGRESS', 'DONE', 'CANCELLED']);
  });
});

describe('isOpenAction', () => {
  it('is true for OPEN and IN_PROGRESS only', () => {
    expect(ALL.filter(isOpenAction)).toEqual(['OPEN', 'IN_PROGRESS']);
  });
});

describe('isOverdue', () => {
  it('TC-1.1-04 is true for an open action past its due date', () => {
    expect(isOverdue('2026-12-02', 'OPEN', '2026-12-03')).toBe(true);
    expect(isOverdue('2026-12-02', 'IN_PROGRESS', '2026-12-03')).toBe(true);
  });

  it('TC-1.1-05 is false when due today', () => {
    expect(isOverdue('2026-12-03', 'OPEN', '2026-12-03')).toBe(false);
  });

  it('TC-1.1-06 is false for DONE and CANCELLED', () => {
    expect(isOverdue('2026-12-02', 'DONE', '2026-12-03')).toBe(false);
    expect(isOverdue('2026-12-02', 'CANCELLED', '2026-12-03')).toBe(false);
  });

  it('TC-1.1-07 is false without a due date', () => {
    expect(isOverdue(null, 'OPEN', '2026-12-03')).toBe(false);
  });

  it('TC-1.1-08 compares across a year boundary', () => {
    expect(isOverdue('2025-12-31', 'OPEN', '2026-01-01')).toBe(true);
    expect(isOverdue('2026-01-01', 'OPEN', '2025-12-31')).toBe(false);
  });
});

describe('calendarDateSchema', () => {
  it('TC-1.1-09 accepts real dates and rejects the rest', () => {
    for (const ok of ['2026-12-03', '2028-02-29']) {
      expect(calendarDateSchema.safeParse(ok).success, ok).toBe(true);
    }
    for (const bad of ['2026-02-30', '2027-02-29', '2026-13-01', '2026-12-3', '2026-12-03T00:00:00Z', '']) {
      expect(calendarDateSchema.safeParse(bad).success, bad).toBe(false);
    }
    expect(calendarDateSchema.safeParse(20261203).success).toBe(false);
    expect(isCalendarDate('2026-00-10')).toBe(false);
  });
});

describe('toDbDate / fromDbDate', () => {
  it('TC-1.1-10 round-trips to the same calendar date', () => {
    expect(toDbDate('2026-12-03').toISOString()).toBe('2026-12-03T00:00:00.000Z');
    expect(fromDbDate(toDbDate('2026-12-03'))).toBe('2026-12-03');
    expect(fromDbDate(toDbDate('2028-02-29'))).toBe('2028-02-29');
  });
});

describe('toDbDate / fromDbDate in other timezones', () => {
  it('TC-1.1-10 gives the same date with TZ America/Los_Angeles and Asia/Kolkata', () => {
    const original = process.env.TZ;
    try {
      for (const tz of ['America/Los_Angeles', 'Asia/Kolkata']) {
        process.env.TZ = tz;
        expect(fromDbDate(toDbDate('2026-12-03')), tz).toBe('2026-12-03');
      }
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });
});
