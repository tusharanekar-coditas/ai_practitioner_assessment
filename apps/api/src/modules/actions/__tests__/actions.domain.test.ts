import { describe, expect, it } from 'vitest';
import type { ActionDetails } from '../actions.domain';
import {
  actionPermissions,
  authorizeActionWrite,
  checkClosedForEdit,
  checkClosedForStatus,
  diffActionDetails,
  normalizeDescription,
  planStatusChange,
} from '../actions.domain';

const NOW = new Date('2026-12-03T10:00:00Z');

const current: ActionDetails = {
  title: 'Roll back deploy',
  description: 'Old text',
  ownerId: 'resp',
  dueDate: '2026-12-10',
};
const bare: ActionDetails = { title: 'T', description: null, ownerId: 'resp', dueDate: null };

describe('authorizeActionWrite', () => {
  it('TC-2.1-01 the owner and the COMMANDER may, nobody else', () => {
    const run = (viewerId: string, viewerRole: Parameters<typeof authorizeActionWrite>[0]['viewerRole']) =>
      authorizeActionWrite({ viewerId, viewerRole, ownerId: 'resp' });
    expect(run('resp', null)).toEqual({ ok: true });
    expect(run('ic', 'COMMANDER')).toEqual({ ok: true });
    expect(run('resp2', 'RESPONDER')).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(run('cl', 'COMMS_LEAD')).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(run('obs', 'OBSERVER')).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(run('outsider', null)).toEqual({ ok: false, code: 'FORBIDDEN' });
  });
});

describe('checkClosedForStatus', () => {
  it('TC-2.1-02 refuses a MITIGATION on a CLOSED incident only', () => {
    expect(checkClosedForStatus({ incidentStatus: 'CLOSED', type: 'MITIGATION' })).toEqual({
      ok: false,
      code: 'INCIDENT_CLOSED',
    });
    expect(checkClosedForStatus({ incidentStatus: 'CLOSED', type: 'FOLLOW_UP' })).toEqual({ ok: true });
    expect(checkClosedForStatus({ incidentStatus: 'RESOLVED', type: 'MITIGATION' })).toEqual({ ok: true });
  });
});

describe('checkClosedForEdit', () => {
  it('TC-2.1-03 refuses CLOSED, allows every other status', () => {
    expect(checkClosedForEdit({ incidentStatus: 'CLOSED' })).toEqual({ ok: false, code: 'INCIDENT_CLOSED' });
    for (const incidentStatus of ['INVESTIGATING', 'IDENTIFIED', 'MONITORING', 'RESOLVED'] as const) {
      expect(checkClosedForEdit({ incidentStatus })).toEqual({ ok: true });
    }
  });
});

describe('planStatusChange', () => {
  it('TC-2.1-04 sets endedAt when entering DONE or CANCELLED', () => {
    expect(planStatusChange({ from: 'OPEN', to: 'DONE', now: NOW })).toEqual({
      ok: true,
      status: 'DONE',
      endedAt: NOW,
    });
    expect(planStatusChange({ from: 'IN_PROGRESS', to: 'CANCELLED', now: NOW })).toEqual({
      ok: true,
      status: 'CANCELLED',
      endedAt: NOW,
    });
  });

  it('TC-2.1-05 clears endedAt on reopen, step back and start', () => {
    for (const [from, to] of [
      ['DONE', 'OPEN'],
      ['IN_PROGRESS', 'OPEN'],
      ['OPEN', 'IN_PROGRESS'],
    ] as const) {
      expect(planStatusChange({ from, to, now: NOW })).toEqual({ ok: true, status: to, endedAt: null });
    }
  });

  it('TC-2.1-06 refuses DONE to CANCELLED with the allowed statuses', () => {
    expect(planStatusChange({ from: 'DONE', to: 'CANCELLED', now: NOW })).toEqual({
      ok: false,
      code: 'INVALID_TRANSITION',
      details: { from: 'DONE', to: 'CANCELLED', allowed: ['OPEN'] },
    });
  });

  it('TC-2.1-07 the same status is NO_CHANGE', () => {
    expect(planStatusChange({ from: 'OPEN', to: 'OPEN', now: NOW })).toEqual({
      ok: false,
      code: 'NO_CHANGE',
    });
  });
});

describe('normalizeDescription', () => {
  it('trims, and turns empty, blank, null and undefined into null', () => {
    expect(normalizeDescription('  text ')).toBe('text');
    expect(normalizeDescription('   ')).toBeNull();
    expect(normalizeDescription('')).toBeNull();
    expect(normalizeDescription(null)).toBeNull();
    expect(normalizeDescription(undefined)).toBeNull();
  });
});

describe('diffActionDetails', () => {
  it('TC-2.1-08 same title (after trim), description, owner and due date change nothing', () => {
    const diff = diffActionDetails(current, {
      title: '  Roll back deploy ',
      description: ' Old text',
      ownerId: 'resp',
      dueDate: '2026-12-10',
    });
    expect(diff).toEqual({ fields: [], changes: {}, ownerChange: null, data: {} });
    expect(diffActionDetails(current, {}).fields).toEqual([]);
  });

  it('TC-2.1-09 a title change lists title { from, to }', () => {
    const diff = diffActionDetails(current, { title: ' New ' });
    expect(diff.fields).toEqual(['title']);
    expect(diff.changes).toEqual({ title: { from: 'Roll back deploy', to: 'New' } });
    expect(diff.data).toEqual({ title: 'New' });
  });

  it('TC-2.1-10 a description change is { changed: true } and never copies the text', () => {
    const diff = diffActionDetails(current, { description: 'secret text' });
    expect(diff.fields).toEqual(['description']);
    expect(diff.changes).toEqual({ description: { changed: true } });
    expect(JSON.stringify(diff.changes)).not.toContain('secret');
    expect(diff.data).toEqual({ description: 'secret text' });
  });

  it('a description cleared to null counts as a change when there was text', () => {
    expect(diffActionDetails(current, { description: null }).data).toEqual({ description: null });
  });

  it('TC-2.1-11 a blank description over null is no change', () => {
    expect(diffActionDetails(bare, { description: '  ' }).fields).toEqual([]);
    expect(diffActionDetails(bare, { description: null }).fields).toEqual([]);
  });

  it('TC-2.1-12 a due date can be cleared and set', () => {
    expect(diffActionDetails(current, { dueDate: null }).changes).toEqual({
      dueDate: { from: '2026-12-10', to: null },
    });
    expect(diffActionDetails(bare, { dueDate: '2026-12-20' }).changes).toEqual({
      dueDate: { from: null, to: '2026-12-20' },
    });
    expect(diffActionDetails(current, { dueDate: '2026-12-10' }).fields).toEqual([]);
  });

  it('a new owner is reported as ownerChange, the same owner is not', () => {
    const diff = diffActionDetails(current, { ownerId: 'resp2' });
    expect(diff.fields).toEqual(['ownerId']);
    expect(diff.ownerChange).toEqual({ fromId: 'resp', toId: 'resp2' });
    expect(diff.data).toEqual({ ownerId: 'resp2' });
    expect(diffActionDetails(current, { ownerId: 'resp' }).ownerChange).toBeNull();
  });

  it('TC-2.1-13 owner, title and due date together give one diff with three fields', () => {
    const diff = diffActionDetails(current, { ownerId: 'resp2', title: 'X', dueDate: '2026-12-11' });
    expect(diff.fields).toEqual(['title', 'ownerId', 'dueDate']);
    expect(diff.data).toEqual({ title: 'X', ownerId: 'resp2', dueDate: '2026-12-11' });
  });
});

describe('actionPermissions', () => {
  const base = {
    viewerId: 'resp',
    viewerRole: null,
    ownerId: 'resp',
    type: 'MITIGATION',
    incidentStatus: 'INVESTIGATING',
  } as const;

  it('TC-2.1-14 owner on an open incident can do both', () => {
    expect(actionPermissions(base)).toEqual({ canChangeStatus: true, canEdit: true });
  });

  it('IC on a CLOSED MITIGATION can do neither', () => {
    expect(
      actionPermissions({ ...base, viewerId: 'ic', viewerRole: 'COMMANDER', incidentStatus: 'CLOSED' }),
    ).toEqual({ canChangeStatus: false, canEdit: false });
  });

  it('IC on a CLOSED FOLLOW_UP can change status but not edit', () => {
    expect(
      actionPermissions({
        ...base,
        viewerId: 'ic',
        viewerRole: 'COMMANDER',
        type: 'FOLLOW_UP',
        incidentStatus: 'CLOSED',
      }),
    ).toEqual({ canChangeStatus: true, canEdit: false });
  });

  it('a Responder who is not the owner can do neither', () => {
    expect(actionPermissions({ ...base, viewerId: 'resp2', viewerRole: 'RESPONDER' })).toEqual({
      canChangeStatus: false,
      canEdit: false,
    });
  });

  it('without a viewer every permission is false', () => {
    expect(actionPermissions({ ...base, viewerId: null })).toEqual({
      canChangeStatus: false,
      canEdit: false,
    });
  });
});
