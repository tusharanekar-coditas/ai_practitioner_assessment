// Sample catalog and incidents (incidents UC-10, plan 5.6). Called by `prisma/seed.ts` after the users step.
//
// Incidents are built through the real service functions (declare, change status), as the demo users, with a clock
// that steps back in time. So the IC rows and the timeline entries match what the app itself would have written.
// Safe to re-run: services are found by name and incidents by exact title, and existing ones are left alone.
import type { IncidentStatus, Severity } from '@im/shared';
import type { PrismaClient } from '@prisma/client';
import { createServices } from '../../src/app';
import { createLogger } from '../../src/common/logger';
import type { Config } from '../../src/config';

export const SEED_SERVICES = [
  { name: 'Checkout API', owningTeam: 'Payments', description: 'Cart and checkout HTTP API' },
  { name: 'Payments Gateway', owningTeam: 'Payments', description: 'Card and wallet payment processing' },
  { name: 'Auth Service', owningTeam: 'Identity', description: 'Login, sessions and tokens' },
  { name: 'Search', owningTeam: 'Discovery', description: 'Product search and indexing' },
  { name: 'Notifications', owningTeam: 'Engagement', description: 'Email and push notifications' },
  { name: 'Legacy Reports', owningTeam: 'Data', description: 'Old reporting jobs, being retired' },
] as const;

/** Name of the service that is archived after its incident is seeded (it stays linked to that incident). */
export const ARCHIVED_SERVICE = 'Legacy Reports';

interface IncidentPlan {
  /** Exact title: a re-run skips an incident with this title. */
  title: string;
  summary: string;
  severity: Severity;
  /** The status the incident ends in. */
  target: IncidentStatus;
  services: string[];
  /** Demo user email who declares the incident and is its IC. */
  commanderEmail: string;
  /** Minutes before "now" that it was declared. */
  declaredMinutesAgo: number;
  /** Minutes before "now" of each step on the way to `target`, oldest first (one per status step). */
  stepMinutesAgo: number[];
}

const MIN = 1;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const SEED_INCIDENTS: IncidentPlan[] = [
  {
    title: 'Checkout API returning 500 errors',
    summary: 'Customers see "Something went wrong" when paying. Error rate on /checkout is above 40%.',
    severity: 'SEV1',
    target: 'INVESTIGATING',
    services: ['Checkout API', 'Payments Gateway'],
    commanderEmail: 'alice@example.test',
    declaredMinutesAgo: 45 * MIN,
    stepMinutesAgo: [],
  },
  {
    title: 'Search results are out of date',
    summary: 'New products do not appear in search. The indexer queue is growing.',
    severity: 'SEV2',
    target: 'IDENTIFIED',
    services: ['Search'],
    commanderEmail: 'bob@example.test',
    declaredMinutesAgo: 3 * HOUR,
    stepMinutesAgo: [2 * HOUR],
  },
  {
    title: 'Notification emails are delayed',
    summary: 'Order confirmation emails arrive 20 to 30 minutes late for some customers.',
    severity: 'SEV3',
    target: 'MONITORING',
    services: ['Notifications'],
    commanderEmail: 'alice@example.test',
    declaredMinutesAgo: 6 * HOUR,
    stepMinutesAgo: [5 * HOUR, 4 * HOUR],
  },
  {
    title: 'Some users cannot log in',
    summary: 'About 5% of login attempts fail with a token error since the last release.',
    severity: 'SEV2',
    target: 'RESOLVED',
    services: ['Auth Service'],
    commanderEmail: 'bob@example.test',
    declaredMinutesAgo: 26 * HOUR,
    stepMinutesAgo: [25 * HOUR, 24 * HOUR, 22 * HOUR],
  },
  {
    title: 'Typo in the invoice PDF footer',
    summary: 'The footer on generated invoices has a spelling mistake in the company name.',
    severity: 'SEV4',
    target: 'CLOSED',
    services: ['Legacy Reports'],
    commanderEmail: 'alice@example.test',
    declaredMinutesAgo: 3 * DAY,
    stepMinutesAgo: [3 * DAY - 2 * HOUR, 3 * DAY - 4 * HOUR, 3 * DAY - 6 * HOUR, 2 * DAY],
  },
  {
    title: 'Payments database failover in progress',
    summary: 'The primary payments database became unreachable and the replica is being promoted.',
    severity: 'SEV1',
    target: 'INVESTIGATING',
    services: ['Payments Gateway', 'Auth Service'],
    commanderEmail: 'bob@example.test',
    declaredMinutesAgo: 20 * MIN,
    stepMinutesAgo: [],
  },
];

/** The statuses between `INVESTIGATING` and `target`, in lifecycle order. */
const PATH: IncidentStatus[] = ['IDENTIFIED', 'MONITORING', 'RESOLVED', 'CLOSED'];

/**
 * `createServices` only reads `config.nodeEnv` (for the default log level), and the seed passes its own logger.
 * A full `Config` needs a session secret and so on, which seeding has no use for.
 */
const SEED_CONFIG: Config = {
  nodeEnv: 'production',
  port: 0,
  databaseUrl: '',
  sessionSecret: '',
  webOrigin: 'http://localhost',
};

/**
 * Adds the sample catalog and incidents. Needs the Admin and the demo Members to exist already (the users step).
 * Returns how many incidents it created; `0` on a re-run.
 */
export async function seedIncidents(
  prisma: PrismaClient,
  options: { adminEmail: string; now?: Date },
): Promise<{ incidentsCreated: number }> {
  const base = (options.now ?? new Date()).getTime();
  let current = base;
  const clock = () => new Date(current);
  const at = (minutesAgo: number) => {
    current = base - minutesAgo * 60_000;
  };

  const services = createServices({
    prisma,
    config: SEED_CONFIG,
    clock,
    logger: createLogger({ level: 'silent' }),
  });

  const actorByEmail = async (email: string) => {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) throw new Error(`Seed: user ${email} does not exist yet (run the users step first)`);
    return { id: user.id, name: user.name, email: user.email, appRole: user.appRole };
  };
  const admin = await actorByEmail(options.adminEmail);

  // Services: found by name, ignoring case. Created active; the archived one is archived below.
  const serviceIdByName = new Map<string, string>();
  for (const svc of SEED_SERVICES) {
    const existing = await prisma.service.findFirst({
      where: { name: { equals: svc.name, mode: 'insensitive' } },
    });
    const row = existing ?? (await services.servicesService.create(admin, { ...svc }));
    serviceIdByName.set(svc.name, row.id);
  }

  let incidentsCreated = 0;
  let archiveLegacy = false;
  for (const plan of SEED_INCIDENTS) {
    if (await prisma.incident.findFirst({ where: { title: plan.title } })) continue;

    const commander = await actorByEmail(plan.commanderEmail);
    at(plan.declaredMinutesAgo);
    const declared = await services.incidentService.declare(commander, {
      title: plan.title,
      summary: plan.summary,
      severity: plan.severity,
      serviceIds: plan.services.map((name) => {
        const id = serviceIdByName.get(name);
        if (!id) throw new Error(`Seed: unknown service ${name}`);
        return id;
      }),
    });

    const steps = PATH.slice(0, PATH.indexOf(plan.target) + 1);
    for (const [i, status] of steps.entries()) {
      at(plan.stepMinutesAgo[i] ?? plan.declaredMinutesAgo);
      await services.incidentService.changeStatus(commander, declared.id, { status });
    }
    incidentsCreated++;
    if (plan.services.includes(ARCHIVED_SERVICE)) archiveLegacy = true;
  }

  // Archived only once its incident exists, so declare could still link it (archived services cannot be added).
  if (archiveLegacy) {
    const id = serviceIdByName.get(ARCHIVED_SERVICE);
    if (id) await services.servicesService.archive(admin, id);
  }
  return { incidentsCreated };
}
