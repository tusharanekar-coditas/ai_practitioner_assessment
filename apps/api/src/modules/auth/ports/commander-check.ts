import type { Tx } from '../../../common/db';

/**
 * What `auth` needs from `incidents` / `people` for AU-R15: the open incidents a user is Incident Commander of.
 * The `incidents` build plugs in the real version (`participantService.listOpenIncidentsCommandedBy`).
 */
export interface CommanderCheck {
  /** Open means any status except `CLOSED`. Pass `tx` to read inside the caller's transaction. */
  listOpenIncidentsCommandedBy(userId: string, opts?: { tx?: Tx }): Promise<{ id: string; number: string }[]>;
}

/** Default until `incidents` exists: nobody commands anything, so deactivation is never blocked. */
export const noIncidentsCommanderCheck: CommanderCheck = {
  listOpenIncidentsCommandedBy: async () => [],
};
