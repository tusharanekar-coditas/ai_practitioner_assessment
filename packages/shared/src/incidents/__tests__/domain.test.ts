import { describe, expect, it } from 'vitest';
import {
  allowedNextStatuses,
  formatDuration,
  formatIncidentNumber,
  incidentDuration,
  isActiveStatus,
  parseIncidentRef,
} from '../domain.js';
import { IncidentStatus } from '../enums.js';

const MIN = 60_000;

describe('isActiveStatus', () => {
  it('TC-1.2-01 is true only for INVESTIGATING, IDENTIFIED, MONITORING', () => {
    expect(isActiveStatus('INVESTIGATING')).toBe(true);
    expect(isActiveStatus('IDENTIFIED')).toBe(true);
    expect(isActiveStatus('MONITORING')).toBe(true);
    expect(isActiveStatus('RESOLVED')).toBe(false);
    expect(isActiveStatus('CLOSED')).toBe(false);
  });
});

describe('allowedNextStatuses', () => {
  it('TC-1.2-02 lists the next statuses of every status', () => {
    expect(allowedNextStatuses(IncidentStatus.INVESTIGATING)).toEqual(['IDENTIFIED']);
    expect(allowedNextStatuses(IncidentStatus.IDENTIFIED)).toEqual(['MONITORING']);
    expect(allowedNextStatuses(IncidentStatus.MONITORING)).toEqual(['RESOLVED', 'IDENTIFIED']);
    expect(allowedNextStatuses(IncidentStatus.RESOLVED)).toEqual(['CLOSED', 'MONITORING']);
    expect(allowedNextStatuses(IncidentStatus.CLOSED)).toEqual([]);
  });

  it('returns a copy callers can change', () => {
    allowedNextStatuses(IncidentStatus.MONITORING).pop();
    expect(allowedNextStatuses(IncidentStatus.MONITORING)).toHaveLength(2);
  });
});

describe('formatIncidentNumber', () => {
  it('TC-1.2-03 pads to 4 digits and grows past 9999', () => {
    expect(formatIncidentNumber(1)).toBe('INC-0001');
    expect(formatIncidentNumber(42)).toBe('INC-0042');
    expect(formatIncidentNumber(9999)).toBe('INC-9999');
    expect(formatIncidentNumber(10000)).toBe('INC-10000');
  });
});

describe('parseIncidentRef', () => {
  it('TC-1.2-04 reads readable numbers in any case with optional leading zeros', () => {
    expect(parseIncidentRef('INC-0042')).toEqual({ kind: 'number', seq: 42 });
    expect(parseIncidentRef('inc-42')).toEqual({ kind: 'number', seq: 42 });
    expect(parseIncidentRef('INC-00042')).toEqual({ kind: 'number', seq: 42 });
  });

  it('TC-1.2-05 reads a UUID', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(parseIncidentRef(id)).toEqual({ kind: 'uuid', id });
  });

  it('TC-1.2-06 junk gives null', () => {
    expect(parseIncidentRef('INC-0')).toBeNull();
    expect(parseIncidentRef('x')).toBeNull();
    expect(parseIncidentRef('INC-1; DROP')).toBeNull();
    expect(parseIncidentRef('INC-')).toBeNull();
    expect(parseIncidentRef('')).toBeNull();
    expect(parseIncidentRef('INC-99999999999')).toBeNull();
  });
});

describe('incidentDuration', () => {
  const t0 = new Date('2026-12-03T10:00:00Z');
  it('TC-1.2-07 uses now while unresolved and resolvedAt once resolved', () => {
    const now = new Date(t0.getTime() + 90 * MIN);
    expect(incidentDuration(t0, null, now)).toBe(90 * MIN);
    expect(incidentDuration(t0, new Date(t0.getTime() + 30 * MIN), now)).toBe(30 * MIN);
  });

  it('accepts ISO strings and never goes negative', () => {
    expect(incidentDuration('2026-12-03T10:00:00Z', '2026-12-03T10:05:00Z', t0)).toBe(5 * MIN);
    expect(incidentDuration('2026-12-03T10:00:00Z', null, '2026-12-03T09:00:00Z')).toBe(0);
  });
});

describe('formatDuration', () => {
  it('formats minutes, hours and days compactly', () => {
    expect(formatDuration(10_000)).toBe('<1m');
    expect(formatDuration(45 * MIN)).toBe('45m');
    expect(formatDuration(125 * MIN)).toBe('2h 5m');
    expect(formatDuration((3 * 1440 + 4 * 60 + 7) * MIN)).toBe('3d 4h');
  });
});
