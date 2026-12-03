// Sample participants for the seeded incidents (people UC-1, UC-2). Called by `prisma/seed.ts` after the incidents step.
//
// Everything goes through `peopleService` as the demo users (the IC adds the Comms Lead, everyone else joins
// themself), so participant rows and timeline entries are what the app itself would have written.
// Safe to re-run: a user who already has a role on the incident is skipped, and CLOSED incidents are left alone
// (they are read-only). The incident row itself comes from the incidents step.
import type { PrismaClient } from '@prisma/client';
import { createServices } from '../../src/app';
import { createLogger } from '../../src/common/logger';
import type { Config } from '../../src/config';
import { SEED_INCIDENTS } from './incidents';

interface PeoplePlan {
  /** Added by the IC with the Comms Lead role. */
  commsLead?: string;
  /** Join themself as Responder. */
  responders: string[];
  /** Join themself as Observer. */
  observers: string[];
}

/** Demo people per seeded incident title (the IC comes from the incidents plan). */
export const SEED_PEOPLE: Record<string, PeoplePlan> = {
  'Checkout API returning 500 errors': {
    commsLead: 'carol@example.test',
    responders: ['bob@example.test', 'dave@example.test'],
    observers: ['erin@example.test'],
  },
  'Search results are out of date': {
    responders: ['alice@example.test', 'dave@example.test'],
    observers: ['erin@example.test'],
  },
  'Notification emails are delayed': {
    commsLead: 'dave@example.test',
    responders: ['bob@example.test'],
    observers: ['carol@example.test'],
  },
  'Some users cannot log in': {
    commsLead: 'erin@example.test',
    responders: ['alice@example.test', 'carol@example.test'],
    observers: [],
  },
  'Payments database failover in progress': {
    commsLead: 'alice@example.test',
    responders: ['carol@example.test', 'erin@example.test'],
    observers: ['dave@example.test'],
  },
};

/** Same reason as in the incidents seed: `createServices` only reads `nodeEnv`. */
const SEED_CONFIG: Config = {
  nodeEnv: 'production',
  port: 0,
  databaseUrl: '',
  sessionSecret: '',
  webOrigin: 'http://localhost',
};

/** Adds the sample participants. Returns how many people changes it made; `0` on a re-run. */
export async function seedPeople(
  prisma: PrismaClient,
  options: { now?: Date } = {},
): Promise<{ participantsAdded: number }> {
  const base = (options.now ?? new Date()).getTime();
  let current = base;
  const services = createServices({
    prisma,
    config: SEED_CONFIG,
    clock: () => new Date(current),
    logger: createLogger({ level: 'silent' }),
  });

  const actorByEmail = async (email: string) => {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) throw new Error(`Seed: user ${email} does not exist yet (run the users step first)`);
    return { id: user.id, name: user.name, email: user.email, appRole: user.appRole };
  };

  let participantsAdded = 0;
  for (const incidentPlan of SEED_INCIDENTS) {
    const people = SEED_PEOPLE[incidentPlan.title];
    if (!people) continue;
    const incident = await prisma.incident.findFirst({ where: { title: incidentPlan.title } });
    if (!incident || incident.status === 'CLOSED') continue;

    // The people joined a few minutes after the incident was declared, but never in the future.
    const minutesAgo = Math.max(1, incidentPlan.declaredMinutesAgo - 5);
    const at = (offset: number) => {
      current = base - Math.max(1, minutesAgo - offset) * 60_000;
    };
    const has = async (userId: string) =>
      (await prisma.participant.count({ where: { incidentId: incident.id, userId } })) > 0;

    let step = 0;
    const commander = await actorByEmail(incidentPlan.commanderEmail);
    if (people.commsLead) {
      const lead = await actorByEmail(people.commsLead);
      if (!(await has(lead.id))) {
        at(step++);
        await services.peopleService.add(commander, incident.id, { userId: lead.id, role: 'COMMS_LEAD' });
        participantsAdded++;
      }
    }
    for (const [emails, role] of [
      [people.responders, 'RESPONDER'],
      [people.observers, 'OBSERVER'],
    ] as const) {
      for (const email of emails) {
        const user = await actorByEmail(email);
        if (await has(user.id)) continue;
        at(step++);
        await services.peopleService.join(user, incident.id, role);
        participantsAdded++;
      }
    }
  }
  return { participantsAdded };
}
