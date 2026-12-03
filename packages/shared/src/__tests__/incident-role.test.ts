import { describe, expect, it } from 'vitest';
import { IncidentRole } from '../index.js';

describe('IncidentRole', () => {
  it('TC-E.1-05 is exported from the shared package with the four roles', () => {
    expect(Object.values(IncidentRole)).toEqual(['COMMANDER', 'COMMS_LEAD', 'RESPONDER', 'OBSERVER']);
  });
});
