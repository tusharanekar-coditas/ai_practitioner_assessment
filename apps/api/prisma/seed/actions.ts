// Sample action items for the seeded incidents (actions plan section 4.9). Called by `prisma/seed.ts` after the people step.
//
// Everything goes through `actionService` as the incident's IC, so the rows come with the timeline entries the app
// itself would have written. Safe to re-run: an action is found by incident and exact title before it is created.
// CLOSED incidents are left alone: the service refuses to create actions on them (AC-R9).
import type { ActionStatus, ActionType } from '@im/shared';
import type { PrismaClient } from '@prisma/client';
import { createServices } from '../../src/app';
import { createLogger } from '../../src/common/logger';
import type { Config } from '../../src/config';
import { SEED_INCIDENTS } from './incidents';

interface ActionPlan {
  incidentTitle: string;
  title: string;
  type: ActionType;
  ownerEmail: string;
  /** Status to move the new action to (through `changeStatus`). `OPEN` leaves it as created. */
  status: ActionStatus;
  /** Due date as days from today. Negative is in the past (overdue while open). */
  dueInDays: number;
}

export const SEED_ACTIONS: ActionPlan[] = [
  // The MONITORING incident: two mitigations (one in progress, one done) and one overdue open action.
  {
    incidentTitle: 'Notification emails are delayed',
    title: 'Drain the delayed email queue',
    type: 'MITIGATION',
    ownerEmail: 'bob@example.test',
    status: 'IN_PROGRESS',
    dueInDays: 1,
  },
  {
    incidentTitle: 'Notification emails are delayed',
    title: 'Scale up the notification workers',
    type: 'MITIGATION',
    ownerEmail: 'dave@example.test',
    status: 'DONE',
    dueInDays: 0,
  },
  {
    incidentTitle: 'Notification emails are delayed',
    title: 'Resend the missed order confirmations',
    type: 'MITIGATION',
    ownerEmail: 'bob@example.test',
    status: 'OPEN',
    dueInDays: -2,
  },
  // The RESOLVED incident: one follow-up, due in two weeks.
  {
    incidentTitle: 'Some users cannot log in',
    title: 'Add an alert for token errors after a release',
    type: 'FOLLOW_UP',
    ownerEmail: 'alice@example.test',
    status: 'OPEN',
    dueInDays: 14,
  },
];

/** Same reason as in the other seed steps: `createServices` only reads `nodeEnv`. */
const SEED_CONFIG: Config = {
  nodeEnv: 'production',
  port: 0,
  databaseUrl: '',
  sessionSecret: '',
  webOrigin: 'http://localhost',
};

const DAY = 24 * 60 * 60 * 1000;

/** Adds the sample actions. Returns how many it created; `0` on a re-run. */
export async function seedActions(
  prisma: PrismaClient,
  options: { now?: Date } = {},
): Promise<{ actionsCreated: number }> {
  const now = options.now ?? new Date();
  const services = createServices({
    prisma,
    config: SEED_CONFIG,
    clock: () => now,
    logger: createLogger({ level: 'silent' }),
  });

  const userByEmail = async (email: string) => {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) throw new Error(`Seed: user ${email} does not exist yet (run the users step first)`);
    return user;
  };

  let actionsCreated = 0;
  for (const plan of SEED_ACTIONS) {
    const incident = await prisma.incident.findFirst({ where: { title: plan.incidentTitle } });
    if (!incident || incident.status === 'CLOSED') continue;
    if (await prisma.actionItem.findFirst({ where: { incidentId: incident.id, title: plan.title } }))
      continue;

    const incidentPlan = SEED_INCIDENTS.find((p) => p.title === plan.incidentTitle);
    if (!incidentPlan) throw new Error(`Seed: no incident plan for "${plan.incidentTitle}"`);
    const commander = await userByEmail(incidentPlan.commanderEmail);
    const owner = await userByEmail(plan.ownerEmail);

    const created = await services.actionService.create(commander, incident.id, {
      title: plan.title,
      type: plan.type,
      ownerId: owner.id,
      dueDate: new Date(now.getTime() + plan.dueInDays * DAY).toISOString().slice(0, 10),
    });
    if (plan.status !== 'OPEN') {
      await services.actionService.changeStatus(commander, created.id, { status: plan.status });
    }
    actionsCreated++;
  }
  return { actionsCreated };
}
