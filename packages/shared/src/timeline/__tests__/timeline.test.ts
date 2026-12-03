import { describe, expect, it } from 'vitest';
import {
  TimelineEntryType,
  formatTimelineEntry,
  parseTimelineDetails,
  timelineDetailsSchemas,
  timelineEntryInputSchema,
} from '../../index.js';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const S1 = '33333333-3333-4333-8333-333333333333';
const S2 = '44444444-4444-4444-8444-444444444444';
const alice = { id: U1, name: 'Alice' };
const bob = { id: U2, name: 'Bob' };
const checkout = { id: S1, name: 'Checkout API' };
const search = { id: S2, name: 'Search' };

/** One valid `details` per type (timeline-postmortem spec section 4.1). */
const VALID: Record<TimelineEntryType, unknown> = {
  INCIDENT_DECLARED: {
    title: 'Checkout down',
    severity: 'SEV2',
    status: 'INVESTIGATING',
    summary: 'Errors on pay',
    services: [checkout],
    commander: alice,
  },
  SEVERITY_CHANGED: { from: 'SEV2', to: 'SEV1' },
  STATUS_CHANGED: { from: 'INVESTIGATING', to: 'IDENTIFIED', isRegression: false },
  SERVICES_CHANGED: { added: [search], removed: [checkout] },
  INCIDENT_DETAILS_CHANGED: { changes: { title: { from: 'A', to: 'B' }, summary: { from: 'x', to: 'y' } } },
  PARTICIPANT_JOINED: { user: bob, role: 'RESPONDER' },
  PARTICIPANT_ADDED: { user: bob, role: 'OBSERVER' },
  PARTICIPANT_ROLE_CHANGED: { user: bob, from: 'RESPONDER', to: 'COMMS_LEAD' },
  PARTICIPANT_LEFT: { user: bob, role: 'RESPONDER' },
  PARTICIPANT_REMOVED: { user: bob, role: 'RESPONDER' },
  COMMANDER_CHANGED: { from: alice, to: bob, formerCommanderRole: 'RESPONDER' },
  ACTION_CREATED: {
    actionItemId: 'a1',
    title: 'Roll back',
    type: 'MITIGATION',
    owner: bob,
    dueDate: '2026-12-10',
    postmortemId: null,
  },
  ACTION_UPDATED: {
    actionItemId: 'a1',
    title: 'Roll back',
    changes: {
      status: { from: 'OPEN', to: 'DONE' },
      owner: { from: alice, to: bob },
      dueDate: { from: null, to: '2026-12-11' },
      title: { from: 'Roll back', to: 'Roll back v2' },
      description: { changed: true },
    },
  },
  STAKEHOLDER_UPDATE_POSTED: {
    stakeholderUpdateId: 's1',
    message: 'We are on it',
    status: 'MONITORING',
    severity: 'SEV2',
  },
  NOTE: {},
  POSTMORTEM_CREATED: { postmortemId: 'p1' },
  POSTMORTEM_STATUS_CHANGED: { postmortemId: 'p1', from: 'DRAFT', to: 'IN_REVIEW' },
};

const ALL_TYPES = Object.values(TimelineEntryType);

describe('TimelineEntryType', () => {
  it('TC-1.3-01 has exactly the 17 values of contract C4', () => {
    expect([...ALL_TYPES].sort()).toEqual(
      [
        'INCIDENT_DECLARED',
        'SEVERITY_CHANGED',
        'STATUS_CHANGED',
        'SERVICES_CHANGED',
        'INCIDENT_DETAILS_CHANGED',
        'PARTICIPANT_JOINED',
        'PARTICIPANT_ADDED',
        'PARTICIPANT_ROLE_CHANGED',
        'PARTICIPANT_LEFT',
        'PARTICIPANT_REMOVED',
        'COMMANDER_CHANGED',
        'ACTION_CREATED',
        'ACTION_UPDATED',
        'STAKEHOLDER_UPDATE_POSTED',
        'NOTE',
        'POSTMORTEM_CREATED',
        'POSTMORTEM_STATUS_CHANGED',
      ].sort(),
    );
    expect(ALL_TYPES).toHaveLength(17);
  });
});

describe('details schemas', () => {
  it('TC-1.3-02 every type accepts a valid details, alone and inside the union', () => {
    for (const type of ALL_TYPES) {
      expect(timelineDetailsSchemas[type].safeParse(VALID[type]).success, type).toBe(true);
      expect(timelineEntryInputSchema.safeParse({ type, details: VALID[type] }).success, type).toBe(true);
    }
  });

  it('rejects details of another type', () => {
    expect(
      timelineEntryInputSchema.safeParse({ type: 'SEVERITY_CHANGED', details: VALID.NOTE }).success,
    ).toBe(false);
    expect(() => parseTimelineDetails('STATUS_CHANGED', VALID.SEVERITY_CHANGED)).toThrow();
  });

  it('TC-1.3-03 SEVERITY_CHANGED rejects a missing "to" and a 1001-char note', () => {
    const s = timelineDetailsSchemas.SEVERITY_CHANGED;
    expect(s.safeParse({ from: 'SEV2' }).success).toBe(false);
    expect(s.safeParse({ from: 'SEV2', to: 'SEV1', note: 'n'.repeat(1001) }).success).toBe(false);
    expect(s.safeParse({ from: 'SEV2', to: 'SEV1', note: 'n'.repeat(1000) }).success).toBe(true);
  });

  it('TC-1.3-04 STATUS_CHANGED rejects details without isRegression', () => {
    expect(
      timelineDetailsSchemas.STATUS_CHANGED.safeParse({ from: 'IDENTIFIED', to: 'MONITORING' }).success,
    ).toBe(false);
  });

  it('TC-1.3-05 INCIDENT_DECLARED rejects details without commander', () => {
    const { commander: _commander, ...rest } = VALID.INCIDENT_DECLARED as Record<string, unknown>;
    expect(timelineDetailsSchemas.INCIDENT_DECLARED.safeParse(rest).success).toBe(false);
  });

  it('rejects unknown extra keys (a wrong shape is a programming error)', () => {
    expect(
      timelineDetailsSchemas.SEVERITY_CHANGED.safeParse({ from: 'SEV1', to: 'SEV2', body: 'x' }).success,
    ).toBe(false);
  });
});

describe('formatTimelineEntry', () => {
  it('TC-1.3-06 gives a non-empty one-line text for every type, never "undefined"', () => {
    for (const type of ALL_TYPES) {
      const out = formatTimelineEntry({
        type,
        details: VALID[type] as Record<string, unknown>,
        body: 'A note',
      });
      expect(out.length, type).toBeGreaterThan(0);
      expect(out, type).not.toContain('undefined');
      expect(out, type).not.toContain('\n');
    }
  });

  it('stays safe on malformed details', () => {
    for (const type of ALL_TYPES) {
      const out = formatTimelineEntry({ type, details: {} });
      expect(out.length, type).toBeGreaterThan(0);
      expect(out, type).not.toContain('undefined');
    }
  });

  it('gives the expected text for the incidents types', () => {
    const f = (type: TimelineEntryType) =>
      formatTimelineEntry({ type, details: VALID[type] as Record<string, unknown> });
    expect(f('INCIDENT_DECLARED')).toBe(
      'Incident declared as SEV2: Checkout down. Services: Checkout API. Commander: Alice',
    );
    expect(f('SEVERITY_CHANGED')).toBe('Severity changed from SEV2 to SEV1');
    expect(f('STATUS_CHANGED')).toBe('Status changed from Investigating to Identified');
    expect(f('INCIDENT_DETAILS_CHANGED')).toBe('Title changed from "A" to "B". Summary edited');
  });

  it('TC-1.3-07 STATUS_CHANGED regression mentions it and includes the note', () => {
    const out = formatTimelineEntry({
      type: 'STATUS_CHANGED',
      details: { from: 'RESOLVED', to: 'MONITORING', isRegression: true, note: 'errors came back' },
    });
    expect(out).toContain('regression');
    expect(out).toContain('errors came back');
    expect(out).toContain('Resolved');
    expect(out).toContain('Monitoring');
  });

  it('TC-1.3-08 SERVICES_CHANGED lists added and removed by snapshot name', () => {
    const out = formatTimelineEntry({
      type: 'SERVICES_CHANGED',
      details: { added: [search], removed: [checkout] },
    });
    expect(out).toContain('Added: Search');
    expect(out).toContain('Removed: Checkout API');
  });

  it('NOTE shows the note body', () => {
    expect(formatTimelineEntry({ type: 'NOTE', details: {}, body: 'Restarted the pods' })).toBe(
      'Restarted the pods',
    );
  });
});
