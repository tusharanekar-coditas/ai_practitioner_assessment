import type { IncidentStatus } from '@im/shared';
import { allowedNextStatuses } from '@im/shared';
import { describe, expect, it } from 'vitest';
import {
  checkStatusTransition,
  diffDetails,
  diffServices,
  statusTimestamps,
  viewerPermissions,
} from '../incidents.domain';

const ALL: IncidentStatus[] = ['INVESTIGATING', 'IDENTIFIED', 'MONITORING', 'RESOLVED', 'CLOSED'];

describe('checkStatusTransition', () => {
  it('TC-1.4-01 allows the 4 forward steps, not as regressions', () => {
    for (const [from, to] of [
      ['INVESTIGATING', 'IDENTIFIED'],
      ['IDENTIFIED', 'MONITORING'],
      ['MONITORING', 'RESOLVED'],
      ['RESOLVED', 'CLOSED'],
    ] as const) {
      expect(checkStatusTransition(from, to)).toEqual({ ok: true, isRegression: false });
    }
  });

  it('TC-1.4-02 allows MONITORING to IDENTIFIED and RESOLVED to MONITORING as regressions', () => {
    expect(checkStatusTransition('MONITORING', 'IDENTIFIED')).toEqual({ ok: true, isRegression: true });
    expect(checkStatusTransition('RESOLVED', 'MONITORING')).toEqual({ ok: true, isRegression: true });
  });

  it('TC-1.4-03 refuses skips', () => {
    for (const [from, to] of [
      ['INVESTIGATING', 'MONITORING'],
      ['INVESTIGATING', 'RESOLVED'],
      ['INVESTIGATING', 'CLOSED'],
      ['IDENTIFIED', 'RESOLVED'],
      ['IDENTIFIED', 'CLOSED'],
      ['MONITORING', 'CLOSED'],
    ] as const) {
      expect(checkStatusTransition(from, to)).toEqual({
        ok: false,
        code: 'INVALID_TRANSITION',
        allowed: allowedNextStatuses(from),
      });
    }
  });

  it('TC-1.4-04 refuses going back more than the two allowed moves', () => {
    for (const [from, to] of [
      ['IDENTIFIED', 'INVESTIGATING'],
      ['MONITORING', 'INVESTIGATING'],
      ['RESOLVED', 'IDENTIFIED'],
      ['RESOLVED', 'INVESTIGATING'],
    ] as const) {
      const r = checkStatusTransition(from, to);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe('INVALID_TRANSITION');
    }
  });

  it('TC-1.4-05 refuses the same status', () => {
    for (const s of ALL.filter((x) => x !== 'CLOSED')) {
      const r = checkStatusTransition(s, s);
      expect(r).toMatchObject({ ok: false, code: 'INVALID_TRANSITION' });
    }
  });

  it('TC-1.4-06 nothing leaves CLOSED', () => {
    for (const to of ALL) {
      expect(checkStatusTransition('CLOSED', to)).toEqual({
        ok: false,
        code: 'INCIDENT_CLOSED',
        allowed: [],
      });
    }
  });

  it('TC-1.4-07 all 25 pairs: 6 ok, 5 INCIDENT_CLOSED, 14 INVALID_TRANSITION', () => {
    const tally = { ok: 0, INCIDENT_CLOSED: 0, INVALID_TRANSITION: 0 };
    for (const from of ALL) {
      for (const to of ALL) {
        const r = checkStatusTransition(from, to);
        if (r.ok) tally.ok++;
        else tally[r.code]++;
      }
    }
    expect(tally).toEqual({ ok: 6, INCIDENT_CLOSED: 5, INVALID_TRANSITION: 14 });
  });
});

describe('statusTimestamps', () => {
  const now = new Date('2026-12-03T12:00:00Z');
  const t1 = new Date('2026-12-03T10:00:00Z');
  const t2 = new Date('2026-12-03T11:00:00Z');

  it('TC-1.4-08 entering RESOLVED sets resolvedAt', () => {
    expect(statusTimestamps('MONITORING', 'RESOLVED', now, { resolvedAt: null })).toEqual({
      resolvedAt: now,
      closedAt: null,
    });
  });

  it('TC-1.4-09 RESOLVED back to MONITORING clears resolvedAt', () => {
    expect(statusTimestamps('RESOLVED', 'MONITORING', now, { resolvedAt: t1 })).toEqual({
      resolvedAt: null,
      closedAt: null,
    });
  });

  it('TC-1.4-10 entering CLOSED sets closedAt and keeps resolvedAt', () => {
    expect(statusTimestamps('RESOLVED', 'CLOSED', now, { resolvedAt: t1 })).toEqual({
      resolvedAt: t1,
      closedAt: now,
    });
  });

  it('TC-1.4-11 other moves keep both', () => {
    expect(statusTimestamps('INVESTIGATING', 'IDENTIFIED', now, { resolvedAt: null })).toEqual({
      resolvedAt: null,
      closedAt: null,
    });
    expect(statusTimestamps('MONITORING', 'IDENTIFIED', now, { resolvedAt: t1, closedAt: t2 })).toEqual({
      resolvedAt: t1,
      closedAt: t2,
    });
  });
});

describe('diffServices', () => {
  it('TC-1.4-12 finds added and removed, ignoring order', () => {
    expect(diffServices(['a', 'b'], ['b', 'c'])).toEqual({ added: ['c'], removed: ['a'] });
    expect(diffServices(['a', 'b'], ['b', 'a'])).toEqual({ added: [], removed: [] });
  });
});

describe('diffDetails', () => {
  const current = { title: 'A', summary: 'S' };

  it('TC-1.4-13 returns only the fields that changed', () => {
    expect(diffDetails(current, { title: 'A' })).toEqual({});
    expect(diffDetails(current, { title: 'B', summary: 'S' })).toEqual({ title: { from: 'A', to: 'B' } });
  });

  it('compares trimmed values, handles both fields and an empty input', () => {
    expect(diffDetails(current, { title: ' A ', summary: ' S ' })).toEqual({});
    expect(diffDetails(current, { summary: 'S2' })).toEqual({ summary: { from: 'S', to: 'S2' } });
    expect(diffDetails(current, {})).toEqual({});
    expect(diffDetails(current, { title: 'B', summary: 'T' })).toEqual({
      title: { from: 'A', to: 'B' },
      summary: { from: 'S', to: 'T' },
    });
  });
});

describe('viewerPermissions', () => {
  it('TC-1.4-14 the IC can do everything on a MONITORING incident', () => {
    expect(viewerPermissions('COMMANDER', 'MONITORING')).toEqual({
      role: 'COMMANDER',
      canChangeSeverity: true,
      canChangeStatus: true,
      canEdit: true,
      allowedNextStatuses: ['RESOLVED', 'IDENTIFIED'],
    });
  });

  it('TC-1.4-15 a Responder can only edit', () => {
    expect(viewerPermissions('RESPONDER', 'IDENTIFIED')).toEqual({
      role: 'RESPONDER',
      canChangeSeverity: false,
      canChangeStatus: false,
      canEdit: true,
      allowedNextStatuses: [],
    });
  });

  it('TC-1.4-16 Comms Lead, Observer and no role can do nothing', () => {
    for (const role of ['COMMS_LEAD', 'OBSERVER', null] as const) {
      expect(viewerPermissions(role, 'MONITORING')).toEqual({
        role,
        canChangeSeverity: false,
        canChangeStatus: false,
        canEdit: false,
        allowedNextStatuses: [],
      });
    }
  });

  it('TC-1.4-17 CLOSED is read-only for everyone, but the role is still reported', () => {
    expect(viewerPermissions('COMMANDER', 'CLOSED')).toEqual({
      role: 'COMMANDER',
      canChangeSeverity: false,
      canChangeStatus: false,
      canEdit: false,
      allowedNextStatuses: [],
    });
    expect(viewerPermissions('RESPONDER', 'CLOSED').canEdit).toBe(false);
  });
});
