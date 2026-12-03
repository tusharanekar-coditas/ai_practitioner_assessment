import type { PostmortemStatus, Severity } from '@im/shared';
import type { Tx } from '../../common/db';

/** Result of the close gate (timeline-postmortem spec section 4.7, UC-12). */
export type CloseGateResult =
  | { ok: true; warning?: 'POSTMORTEM_UNPUBLISHED' }
  | {
      ok: false;
      code: 'POSTMORTEM_REQUIRED';
      details: { severity: Severity; postmortemStatus: PostmortemStatus | null };
    };

export interface PostmortemGate {
  /**
   * Called by `incidents` inside its Close transaction with the incident's current severity (PM-5, rule 4).
   * `ok: false` becomes `409 POSTMORTEM_REQUIRED`. `ok: true` with a warning still closes.
   */
  canClose(tx: Tx, input: { incidentId: string; severity: Severity }): Promise<CloseGateResult>;
}

/**
 * Early stub (timeline-postmortem spec section 9.3, incidents OQ-8): no postmortem can exist yet, so `SEV1` / `SEV2`
 * are refused and `SEV3` / `SEV4` pass. Correct for this build stage. The `timeline-postmortem` build replaces it
 * with the real gate that reads the postmortem.
 */
export const postmortemGate: PostmortemGate = {
  async canClose(_tx, { severity }) {
    if (severity === 'SEV1' || severity === 'SEV2') {
      return { ok: false, code: 'POSTMORTEM_REQUIRED', details: { severity, postmortemStatus: null } };
    }
    return { ok: true };
  },
};
