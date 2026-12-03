import type {
  CreateServiceInput,
  Paginated,
  ServiceDetail,
  ServiceListQuery,
  UpdateServiceInput,
} from '@im/shared';
import { IncidentErrorCode } from '@im/shared';
import type { Service } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { Clock } from '../../common/clock';
import type { Db, Tx } from '../../common/db';
import { UNIQUE_VIOLATION, isPrismaError } from '../../common/db';
import { conflict, forbidden, notFound } from '../../common/errors';
import { servicesRepository as repo, toServiceDetail } from './services.repository';

/** The logged-in user performing an action (`req.user`). */
type Actor = Express.AuthUser;

export interface ServicesServiceDeps {
  prisma: PrismaClient;
  clock: Clock;
  logger: Logger;
}

/** Service catalog (INC-9, UC-9). Archived services are never deleted (OQ-5). */
export interface ServicesService {
  /** Any logged-in user. `status` defaults to `ACTIVE`; ordered by name ignoring case. */
  list(query: ServiceListQuery): Promise<Paginated<ServiceDetail>>;
  /** Admin only. Duplicate name (any case, archived included) is `409 SERVICE_NAME_TAKEN`. */
  create(actor: Actor, input: CreateServiceInput): Promise<ServiceDetail>;
  /** Admin only. Unknown service `404`, then non-Admin `403` (contract C1). */
  update(actor: Actor, id: string, input: UpdateServiceInput): Promise<ServiceDetail>;
  /** Admin only. Idempotent: an archived service keeps its `archivedAt`. */
  archive(actor: Actor, id: string): Promise<ServiceDetail>;
  /** Admin only. Idempotent. */
  restore(actor: Actor, id: string): Promise<ServiceDetail>;

  // ---- Used by the incident flows ----

  /** The active services among `ids` (unknown and archived ones are absent). Reads inside `tx`. */
  findActiveByIds(tx: Tx, ids: string[]): Promise<Service[]>;
  /** Services among `ids`, active or archived. Unknown IDs are absent. */
  findByIds(db: Db, ids: string[]): Promise<Service[]>;
}

function assertAdmin(actor: Actor): void {
  if (actor.appRole !== 'ADMIN') throw forbidden('Only Admins can manage the service catalog');
}

export function createServicesService(deps: ServicesServiceDeps): ServicesService {
  const { prisma, clock, logger } = deps;

  /** Structured admin-action log line (plan section 9). Names and descriptions are not logged. */
  const logAction = (event: string, actor: Actor, serviceId: string) =>
    logger.info({ event, actorId: actor.id, serviceId }, 'Admin catalog action');

  const nameTaken = () =>
    conflict(IncidentErrorCode.SERVICE_NAME_TAKEN, 'A service with this name already exists');

  async function loadOrThrow(id: string): Promise<Service> {
    const row = await repo.findById(prisma, id);
    if (!row) throw notFound('Service not found');
    return row;
  }

  return {
    async list(query) {
      const { page, pageSize } = query;
      const { items, total } = await repo.search(prisma, {
        q: query.q || undefined,
        status: query.status,
        page,
        pageSize,
      });
      return { items: items.map(toServiceDetail), total, page, pageSize };
    },

    async create(actor, input) {
      assertAdmin(actor);
      try {
        const row = await repo.create(prisma, {
          name: input.name,
          description: input.description || null,
          owningTeam: input.owningTeam,
        });
        logAction('service.created', actor, row.id);
        return toServiceDetail(row);
      } catch (err) {
        if (isPrismaError(err, UNIQUE_VIOLATION)) throw nameTaken();
        throw err;
      }
    },

    async update(actor, id, input) {
      await loadOrThrow(id);
      assertAdmin(actor);
      const data: Parameters<typeof repo.update>[2] = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.owningTeam !== undefined) data.owningTeam = input.owningTeam;
      if (input.description !== undefined) data.description = input.description || null;
      try {
        const row = await repo.update(prisma, id, data);
        logAction('service.updated', actor, id);
        return toServiceDetail(row);
      } catch (err) {
        if (isPrismaError(err, UNIQUE_VIOLATION)) throw nameTaken();
        throw err;
      }
    },

    async archive(actor, id) {
      const current = await loadOrThrow(id);
      assertAdmin(actor);
      if (!current.isActive) return toServiceDetail(current);
      const row = await repo.update(prisma, id, { isActive: false, archivedAt: clock() });
      logAction('service.archived', actor, id);
      return toServiceDetail(row);
    },

    async restore(actor, id) {
      const current = await loadOrThrow(id);
      assertAdmin(actor);
      if (current.isActive) return toServiceDetail(current);
      const row = await repo.update(prisma, id, { isActive: true, archivedAt: null });
      logAction('service.restored', actor, id);
      return toServiceDetail(row);
    },

    async findActiveByIds(tx, ids) {
      const rows = await repo.findByIds(tx, ids);
      return rows.filter((r) => r.isActive);
    },

    findByIds(db, ids) {
      return repo.findByIds(db, ids);
    },
  };
}
