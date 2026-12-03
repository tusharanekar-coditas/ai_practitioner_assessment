import type { AppRole, UserDetail, UserSummary } from '@im/shared';
import type { Prisma, User } from '@prisma/client';
import type { Db } from '../../common/db';

/** Columns of the Member view (`UserSummary`). */
const summarySelect = { id: true, name: true, email: true } satisfies Prisma.UserSelect;

/** Columns of the Admin view (`UserDetail`). Never includes `passwordHash`. */
const detailSelect = {
  id: true,
  name: true,
  email: true,
  appRole: true,
  isActive: true,
  mustChangePassword: true,
  lastLoginAt: true,
  deactivatedAt: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

type DetailRow = Prisma.UserGetPayload<{ select: typeof detailSelect }>;

/** Maps a user row (any row with the detail columns) to the public `UserDetail` shape. */
export function toUserDetail(row: DetailRow): UserDetail {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    appRole: row.appRole,
    isActive: row.isActive,
    mustChangePassword: row.mustChangePassword,
    lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
    deactivatedAt: row.deactivatedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toUserSummary(row: { id: string; name: string; email: string }): UserSummary {
  return { id: row.id, name: row.name, email: row.email };
}

export interface MemberSearch {
  q?: string;
  page: number;
  pageSize: number;
}

export interface AdminSearch extends MemberSearch {
  isActive?: boolean;
  appRole?: AppRole;
}

function searchWhere(q: string | undefined): Prisma.UserWhereInput {
  if (!q) return {};
  return {
    OR: [{ name: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }],
  };
}

const ORDER: Prisma.UserOrderByWithRelationInput[] = [{ name: 'asc' }, { id: 'asc' }];

/**
 * Prisma queries for `User` (no business rules). Every function takes the client (`prisma` or a transaction)
 * as its first argument, like `tx` in CONTEXT.md section 10 C3.
 */
export const usersRepository = {
  findById(db: Db, id: string): Promise<User | null> {
    return db.user.findUnique({ where: { id } });
  },

  /** `email` must already be normalized (trimmed, lower-case). */
  findByEmail(db: Db, email: string): Promise<User | null> {
    return db.user.findUnique({ where: { email } });
  },

  create(
    db: Db,
    data: {
      email: string;
      name: string;
      passwordHash: string;
      appRole: AppRole;
      mustChangePassword: boolean;
    },
  ): Promise<User> {
    return db.user.create({ data });
  },

  update(db: Db, id: string, data: Prisma.UserUpdateInput): Promise<User> {
    return db.user.update({ where: { id }, data });
  },

  countActiveAdmins(db: Db): Promise<number> {
    return db.user.count({ where: { appRole: 'ADMIN', isActive: true } });
  },

  /** `id`/`name`/`email` of the given users, active or not. Unknown IDs are simply absent. */
  findSummariesByIds(db: Db, ids: string[]): Promise<UserSummary[]> {
    return db.user.findMany({ where: { id: { in: ids } }, select: summarySelect });
  },

  /** Member view: active users only, `id`/`name`/`email` only, ordered by name (A9). */
  async searchSummaries(db: Db, search: MemberSearch): Promise<{ items: UserSummary[]; total: number }> {
    const where: Prisma.UserWhereInput = { isActive: true, ...searchWhere(search.q) };
    const [rows, total] = await Promise.all([
      db.user.findMany({
        where,
        select: summarySelect,
        orderBy: ORDER,
        skip: (search.page - 1) * search.pageSize,
        take: search.pageSize,
      }),
      db.user.count({ where }),
    ]);
    return { items: rows, total };
  },

  /** Admin view: all users (optionally filtered), full `UserDetail`, ordered by name. */
  async searchDetails(db: Db, search: AdminSearch): Promise<{ items: UserDetail[]; total: number }> {
    const where: Prisma.UserWhereInput = {
      ...searchWhere(search.q),
      ...(search.isActive !== undefined ? { isActive: search.isActive } : {}),
      ...(search.appRole !== undefined ? { appRole: search.appRole } : {}),
    };
    const [rows, total] = await Promise.all([
      db.user.findMany({
        where,
        select: detailSelect,
        orderBy: ORDER,
        skip: (search.page - 1) * search.pageSize,
        take: search.pageSize,
      }),
      db.user.count({ where }),
    ]);
    return { items: rows.map(toUserDetail), total };
  },
};

export type UsersRepository = typeof usersRepository;
