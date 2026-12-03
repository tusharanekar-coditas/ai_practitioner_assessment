import { describe, expect, it } from 'vitest';
import { timelineDetailsSchemas } from '../../timeline/details.js';
import {
  ActionErrorCode,
  DEFAULT_MY_ACTION_STATUSES,
  actionItemQuerySchema,
  actionItemViewSchema,
  changeActionStatusSchema,
  createActionItemSchema,
  createFollowUpInputSchema,
  myActionItemQuerySchema,
  updateActionItemSchema,
} from '../index.js';

const U = '11111111-1111-4111-8111-111111111111';
const V = '22222222-2222-4222-8222-222222222222';

describe('createActionItemSchema', () => {
  it('TC-1.2-01 accepts title, type and ownerId only', () => {
    const parsed = createActionItemSchema.parse({ title: 'Fix DNS', type: 'MITIGATION', ownerId: U });
    expect(parsed).toEqual({ title: 'Fix DNS', type: 'MITIGATION', ownerId: U });
    expect('description' in parsed).toBe(false);
    expect('dueDate' in parsed).toBe(false);
  });

  it('TC-1.2-02 trims the title and enforces 1-200 chars', () => {
    const parse = (title: string) =>
      createActionItemSchema.safeParse({ title, type: 'FOLLOW_UP', ownerId: U });
    const trimmed = parse('  Fix DNS  ');
    expect(trimmed.success && trimmed.data.title).toBe('Fix DNS');
    expect(parse('   ').success).toBe(false);
    expect(parse('a'.repeat(200)).success).toBe(true);
    expect(parse('a'.repeat(201)).success).toBe(false);
  });

  it('TC-1.2-03 enforces 5000 chars on the trimmed description and turns blank into null', () => {
    const parse = (description: string) =>
      createActionItemSchema.safeParse({ title: 'x', type: 'FOLLOW_UP', ownerId: U, description });
    expect(parse('a'.repeat(5000)).success).toBe(true);
    expect(parse('a'.repeat(5001)).success).toBe(false);
    expect(parse(` ${'a'.repeat(5000)} `).success).toBe(true);
    const blank = parse('   ');
    expect(blank.success && blank.data.description).toBeNull();
  });

  it('TC-1.2-04 rejects a missing or lower-case type, a bad owner id and a bad due date', () => {
    const base = { title: 'x', type: 'MITIGATION', ownerId: U };
    expect(createActionItemSchema.safeParse({ title: 'x', ownerId: U }).success).toBe(false);
    expect(createActionItemSchema.safeParse({ ...base, type: 'mitigation' }).success).toBe(false);
    expect(createActionItemSchema.safeParse({ ...base, ownerId: 'abc' }).success).toBe(false);
    expect(createActionItemSchema.safeParse({ ...base, dueDate: '03/12/2026' }).success).toBe(false);
    expect(createActionItemSchema.safeParse({ ...base, dueDate: '2026-12-03' }).success).toBe(true);
    expect(createActionItemSchema.safeParse({ ...base, dueDate: null }).success).toBe(true);
  });

  it('TC-1.2-05 rejects extra keys (postmortemId, status, foo)', () => {
    const base = { title: 'x', type: 'MITIGATION', ownerId: U };
    for (const extra of [{ postmortemId: V }, { status: 'DONE' }, { foo: 1 }]) {
      expect(createActionItemSchema.safeParse({ ...base, ...extra }).success).toBe(false);
    }
  });
});

describe('createFollowUpInputSchema', () => {
  it('TC-1.2-06 has no type key', () => {
    expect(createFollowUpInputSchema.safeParse({ title: 'x', ownerId: U }).success).toBe(true);
    expect(createFollowUpInputSchema.safeParse({ title: 'x', ownerId: U, type: 'MITIGATION' }).success).toBe(
      false,
    );
    expect(createFollowUpInputSchema.safeParse({ title: 'x', ownerId: U, type: 'FOLLOW_UP' }).success).toBe(
      false,
    );
  });
});

describe('updateActionItemSchema', () => {
  const ok = (body: unknown) => updateActionItemSchema.safeParse(body).success;

  it('TC-1.2-07 allows {} and dueDate null, rejects status, type, incidentId, postmortemId', () => {
    expect(ok({})).toBe(true);
    expect(ok({ dueDate: null })).toBe(true);
    expect(ok({ title: ' New ', description: null, ownerId: U, dueDate: '2026-12-05' })).toBe(true);
    expect(ok({ status: 'DONE' })).toBe(false);
    expect(ok({ type: 'MITIGATION' })).toBe(false);
    expect(ok({ incidentId: U })).toBe(false);
    expect(ok({ postmortemId: V })).toBe(false);
  });

  it('keeps the same field rules as create', () => {
    expect(ok({ title: '   ' })).toBe(false);
    expect(ok({ ownerId: 'abc' })).toBe(false);
    expect(ok({ dueDate: '2026-02-30' })).toBe(false);
  });
});

describe('changeActionStatusSchema', () => {
  it('TC-1.2-08 accepts an upper-case status only, no extra keys', () => {
    expect(changeActionStatusSchema.safeParse({ status: 'DONE' }).success).toBe(true);
    expect(changeActionStatusSchema.safeParse({ status: 'done' }).success).toBe(false);
    expect(changeActionStatusSchema.safeParse({}).success).toBe(false);
    expect(changeActionStatusSchema.safeParse({ status: 'DONE', note: 'x' }).success).toBe(false);
  });
});

describe('actionItemQuerySchema', () => {
  it('TC-1.2-09 parses a comma-separated status list and a type', () => {
    expect(actionItemQuerySchema.parse({ status: 'OPEN,DONE' }).status).toEqual(['OPEN', 'DONE']);
    expect(actionItemQuerySchema.parse({ status: ['OPEN', 'DONE'] }).status).toEqual(['OPEN', 'DONE']);
    expect(actionItemQuerySchema.parse({}).status).toBeUndefined();
    expect(actionItemQuerySchema.safeParse({ status: 'ALL' }).success).toBe(false);
    expect(actionItemQuerySchema.safeParse({ status: 'OPEN,FOO' }).success).toBe(false);
    expect(actionItemQuerySchema.safeParse({ status: '' }).success).toBe(false);
    expect(actionItemQuerySchema.parse({ type: 'FOLLOW_UP' }).type).toBe('FOLLOW_UP');
  });

  it('keeps the pagination defaults and rejects unknown keys', () => {
    expect(actionItemQuerySchema.parse({})).toMatchObject({ page: 1, pageSize: 20 });
    expect(actionItemQuerySchema.safeParse({ sort: 'dueDate' }).success).toBe(false);
  });
});

describe('myActionItemQuerySchema', () => {
  it('TC-1.2-10 applies the defaults', () => {
    expect(myActionItemQuerySchema.parse({})).toEqual({
      status: ['OPEN', 'IN_PROGRESS'],
      sort: 'dueDate',
      order: 'asc',
      page: 1,
      pageSize: 20,
    });
    expect(DEFAULT_MY_ACTION_STATUSES).toEqual(['OPEN', 'IN_PROGRESS']);
  });

  it('TC-1.2-11 accepts status=ALL alone and rejects bad values', () => {
    const ok = (q: Record<string, unknown>) => myActionItemQuerySchema.safeParse(q).success;
    expect(myActionItemQuerySchema.parse({ status: 'ALL' }).status).toBe('ALL');
    expect(ok({ status: 'ALL,OPEN' })).toBe(false);
    expect(ok({ sort: 'title' })).toBe(false);
    expect(ok({ order: 'up' })).toBe(false);
    expect(ok({ dueBefore: '2026-12-32' })).toBe(false);
    expect(ok({ pageSize: '101' })).toBe(false);
    expect(ok({ dueBefore: '2026-12-03', sort: 'updatedAt', order: 'desc', type: 'FOLLOW_UP' })).toBe(true);
  });
});

describe('actionItemViewSchema', () => {
  const view = {
    id: U,
    postmortemId: null,
    type: 'MITIGATION',
    title: 'Roll back',
    description: null,
    status: 'OPEN',
    dueDate: '2026-12-10',
    endedAt: null,
    createdAt: '2026-12-03T10:00:00.000Z',
    updatedAt: '2026-12-03T10:00:00.000Z',
    owner: { id: V, name: 'Bob', isActive: true },
    createdBy: { id: U, name: 'Ann' },
    incident: { id: V, number: 'INC-0042', title: 'DB down', status: 'INVESTIGATING' },
    permissions: { canChangeStatus: true, canEdit: true },
  };

  it('TC-1.2-12 parses a full view and rejects a missing permissions or owner.isActive', () => {
    expect(actionItemViewSchema.safeParse(view).success).toBe(true);
    const { permissions: _p, ...noPermissions } = view;
    expect(actionItemViewSchema.safeParse(noPermissions).success).toBe(false);
    expect(actionItemViewSchema.safeParse({ ...view, owner: { id: V, name: 'Bob' } }).success).toBe(false);
  });
});

describe('timeline details for actions', () => {
  const schema = timelineDetailsSchemas;

  it('TC-1.2-13 ACTION_UPDATED accepts description { changed: true } only', () => {
    const base = { actionItemId: U, title: 'x' };
    expect(
      schema.ACTION_UPDATED.safeParse({ ...base, changes: { description: { changed: true } } }).success,
    ).toBe(true);
    expect(
      schema.ACTION_UPDATED.safeParse({ ...base, changes: { description: { from: 'a', to: 'b' } } }).success,
    ).toBe(false);
  });

  it('TC-1.2-14 ACTION_CREATED uses actionItemId, not actionId', () => {
    const rest = {
      title: 'x',
      type: 'MITIGATION',
      owner: { id: U, name: 'Bob' },
      dueDate: null,
      postmortemId: null,
    };
    expect(schema.ACTION_CREATED.safeParse({ actionItemId: U, ...rest }).success).toBe(true);
    expect(schema.ACTION_CREATED.safeParse({ actionId: U, ...rest }).success).toBe(false);
  });
});

describe('error codes', () => {
  it('TC-1.2-15 exports INVALID_OWNER', () => {
    expect(ActionErrorCode.INVALID_OWNER).toBe('INVALID_OWNER');
  });
});
