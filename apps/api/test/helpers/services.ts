import { randomUUID } from 'node:crypto';
import { testPrisma } from './db';

export interface TestService {
  id: string;
  name: string;
  owningTeam: string;
  isActive: boolean;
}

export interface CreateServiceOptions {
  name?: string;
  owningTeam?: string;
  description?: string | null;
  /** `false` creates an archived service. Default `true`. */
  isActive?: boolean;
}

/** Inserts a catalog service straight into the test database. */
export async function createService(options: CreateServiceOptions = {}): Promise<TestService> {
  const isActive = options.isActive ?? true;
  const row = await testPrisma().service.create({
    data: {
      name: options.name ?? `Service ${randomUUID().slice(0, 8)}`,
      owningTeam: options.owningTeam ?? 'Platform',
      description: options.description ?? null,
      isActive,
      archivedAt: isActive ? null : new Date(),
    },
  });
  return { id: row.id, name: row.name, owningTeam: row.owningTeam, isActive: row.isActive };
}

export interface CatalogFixtures {
  svcA: TestService;
  svcB: TestService;
  svcC: TestService;
  /** Archived. */
  svcOld: TestService;
}

/** Default catalog fixtures from testcases.md: three active services and one archived. */
export async function createCatalog(): Promise<CatalogFixtures> {
  return {
    svcA: await createService({ name: 'Checkout API' }),
    svcB: await createService({ name: 'Payments Gateway' }),
    svcC: await createService({ name: 'Search' }),
    svcOld: await createService({ name: 'Legacy Reports', isActive: false }),
  };
}
