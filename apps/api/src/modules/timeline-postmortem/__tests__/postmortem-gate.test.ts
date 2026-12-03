import type { Tx } from '../../../common/db';
import { describe, expect, it } from 'vitest';
import { postmortemGate } from '../postmortem-gate';

// The stub never touches the database, so no transaction is needed.
const tx = {} as Tx;

describe('postmortemGate stub (OQ-8, rule 4)', () => {
  it('TC-2.3-08 refuses SEV1 and SEV2 with POSTMORTEM_REQUIRED and postmortemStatus null', async () => {
    for (const severity of ['SEV1', 'SEV2'] as const) {
      expect(await postmortemGate.canClose(tx, { incidentId: 'i1', severity })).toEqual({
        ok: false,
        code: 'POSTMORTEM_REQUIRED',
        details: { severity, postmortemStatus: null },
      });
    }
  });

  it('TC-2.3-09 lets SEV3 and SEV4 close, with no warning', async () => {
    for (const severity of ['SEV3', 'SEV4'] as const) {
      expect(await postmortemGate.canClose(tx, { incidentId: 'i1', severity })).toEqual({ ok: true });
    }
  });
});
