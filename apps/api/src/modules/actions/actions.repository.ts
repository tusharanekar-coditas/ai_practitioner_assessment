import type { ActionStatus, ActionType, MyActionItemQuery } from '@im/shared';
import { fromDbDate, toDbDate } from '@im/shared';
import type { Prisma } from '@prisma/client';
import type { Db, Tx } from '../../common/db';

/**
 * Read-only projection of one action with the refs of other modules (plan A3, spec section 9.2): the owner and
 * creator from `User`, the incident from `Incident`. One query per page, `select` only, no writes to those tables.
 */
export const viewSelect = {
  id: true,
  incidentId: true,
  postmortemId: true,
  type: true,
  title: true,
  description: true,
  status: true,
  dueDate: true,
  endedAt: true,
  createdAt: true,
  updatedAt: true,
  owner: { select: { id: true, name: true, isActive: true } },
  createdBy: { select: { id: true, name: true } },
  incident: { select: { id: true, seq: true, title: true, status: true } },
} satisfies Prisma.ActionItemSelect;

export type ActionViewRow = Prisma.ActionItemGetPayload<{ select: typeof viewSelect }>;

/** An action as the write flows need it, read under the incident lock. `dueDate` is `YYYY-MM-DD`. */
export interface ActionRecord {
  id: string;
  incidentId: string;
  postmortemId: string | null;
  type: ActionType;
  title: string;
  description: string | null;
  ownerId: string;
  status: ActionStatus;
  dueDate: string | null;
}

export interface NewAction {
  incidentId: string;
  postmortemId: string | null;
  type: ActionType;
  title: string;
  description: string | null;
  ownerId: string;
  createdById: string;
  dueDate: string | null;
}

export interface ActionChanges {
  title?: string;
  description?: string | null;
  ownerId?: string;
  dueDate?: string | null;
  status?: ActionStatus;
  endedAt?: Date | null;
}

export interface Page {
  page: number;
  pageSize: number;
}

export interface IncidentActionFilters {
  status?: ActionStatus[];
  type?: ActionType;
}

export interface OwnerActionFilters {
  status: MyActionItemQuery['status'];
  type?: ActionType;
  dueBefore?: string;
  sort: MyActionItemQuery['sort'];
  order: MyActionItemQuery['order'];
}

/**
 * List order of an incident's actions and a postmortem's follow-ups (spec UC-4, plan A5): the Postgres enum is
 * declared in display order, so `status asc` is OPEN, IN_PROGRESS, DONE, CANCELLED. Then due date (none last), age.
 */
const DISPLAY_ORDER: Prisma.ActionItemOrderByWithRelationInput[] = [
  { status: 'asc' },
  { dueDate: { sort: 'asc', nulls: 'last' } },
  { createdAt: 'asc' },
  { id: 'asc' },
];

/** Order of "My actions" (plan A15): rows without a due date stay last for both directions. */
function ownerOrder(
  sort: OwnerActionFilters['sort'],
  order: OwnerActionFilters['order'],
): Prisma.ActionItemOrderByWithRelationInput[] {
  if (sort === 'dueDate') {
    return [{ dueDate: { sort: order, nulls: 'last' } }, { createdAt: 'asc' }, { id: 'asc' }];
  }
  return [{ [sort]: order }, { id: 'asc' }];
}

const toRecord = (row: {
  id: string;
  incidentId: string;
  postmortemId: string | null;
  type: ActionType;
  title: string;
  description: string | null;
  ownerId: string;
  status: ActionStatus;
  dueDate: Date | null;
}): ActionRecord => ({ ...row, dueDate: row.dueDate ? fromDbDate(row.dueDate) : null });

/** Prisma queries for `ActionItem` (no business rules). Every function takes the client (`prisma` or `tx`) first. */
export const actionsRepository = {
  /** The incident an action belongs to, or `null` when the action does not exist (plan A7 step 1). */
  async findIncidentId(db: Db, actionId: string): Promise<string | null> {
    const row = await db.actionItem.findUnique({ where: { id: actionId }, select: { incidentId: true } });
    return row?.incidentId ?? null;
  },

  /** The action as the write flows need it. Call after taking the incident lock, so the read is fresh. */
  async getForWrite(tx: Tx, actionId: string): Promise<ActionRecord | null> {
    const row = await tx.actionItem.findUnique({
      where: { id: actionId },
      select: {
        id: true,
        incidentId: true,
        postmortemId: true,
        type: true,
        title: true,
        description: true,
        ownerId: true,
        status: true,
        dueDate: true,
      },
    });
    return row ? toRecord(row) : null;
  },

  /** One action with its refs, or `null`. */
  getView(db: Db, actionId: string): Promise<ActionViewRow | null> {
    return db.actionItem.findUnique({ where: { id: actionId }, select: viewSelect });
  },

  /** Inserts an `OPEN` action and returns its id. */
  async insert(tx: Tx, data: NewAction): Promise<string> {
    const row = await tx.actionItem.create({
      data: { ...data, dueDate: data.dueDate === null ? null : toDbDate(data.dueDate) },
      select: { id: true },
    });
    return row.id;
  },

  /** Updates the given columns only. */
  async update(tx: Tx, actionId: string, changes: ActionChanges): Promise<void> {
    const { dueDate, ...rest } = changes;
    await tx.actionItem.update({
      where: { id: actionId },
      data: {
        ...rest,
        ...(dueDate === undefined ? {} : { dueDate: dueDate === null ? null : toDbDate(dueDate) }),
      },
    });
  },

  /** One page of an incident's actions in display order. */
  async listByIncident(
    db: Db,
    incidentId: string,
    filters: IncidentActionFilters,
    page: Page,
  ): Promise<{ rows: ActionViewRow[]; total: number }> {
    const where: Prisma.ActionItemWhereInput = {
      incidentId,
      ...(filters.status ? { status: { in: filters.status } } : {}),
      ...(filters.type ? { type: filters.type } : {}),
    };
    const [rows, total] = await Promise.all([
      db.actionItem.findMany({
        where,
        select: viewSelect,
        orderBy: DISPLAY_ORDER,
        skip: (page.page - 1) * page.pageSize,
        take: page.pageSize,
      }),
      db.actionItem.count({ where }),
    ]);
    return { rows, total };
  },

  /** One page of the actions a user owns, across all incidents (UC-6). */
  async listByOwner(
    db: Db,
    ownerId: string,
    filters: OwnerActionFilters,
    page: Page,
  ): Promise<{ rows: ActionViewRow[]; total: number }> {
    const where: Prisma.ActionItemWhereInput = {
      ownerId,
      ...(filters.status === 'ALL' ? {} : { status: { in: filters.status } }),
      ...(filters.type ? { type: filters.type } : {}),
      // `dueDate < dueBefore` leaves out rows without a due date (SQL comparison with NULL).
      ...(filters.dueBefore ? { dueDate: { lt: toDbDate(filters.dueBefore) } } : {}),
    };
    const [rows, total] = await Promise.all([
      db.actionItem.findMany({
        where,
        select: viewSelect,
        orderBy: ownerOrder(filters.sort, filters.order),
        skip: (page.page - 1) * page.pageSize,
        take: page.pageSize,
      }),
      db.actionItem.count({ where }),
    ]);
    return { rows, total };
  },

  /** Every follow-up linked to a postmortem, in display order, no paging (a postmortem has few). */
  listByPostmortem(db: Db, postmortemId: string): Promise<ActionViewRow[]> {
    return db.actionItem.findMany({ where: { postmortemId }, select: viewSelect, orderBy: DISPLAY_ORDER });
  },
};
