import { describe, expect, it } from 'vitest';
import {
  changeSeveritySchema,
  changeStatusSchema,
  createServiceSchema,
  declareIncidentSchema,
  incidentListQuerySchema,
  incidentRefSchema,
  serviceListQuerySchema,
  updateIncidentSchema,
  updateServiceSchema,
} from '../schemas.js';

const A = '11111111-1111-4111-8111-111111111111';
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const valid = { title: 'Checkout down', severity: 'SEV2', summary: 'Errors on pay', serviceIds: [A] };

describe('declareIncidentSchema', () => {
  it('TC-1.1-01 accepts valid input and trims title and summary', () => {
    const parsed = declareIncidentSchema.parse({ ...valid, title: '  Checkout down  ', summary: ' s ' });
    expect(parsed.title).toBe('Checkout down');
    expect(parsed.summary).toBe('s');
    expect(parsed.severity).toBe('SEV2');
  });

  it('TC-1.1-02 title: blank rejected, 1 and 200 accepted, 201 rejected', () => {
    const t = (title: string) => declareIncidentSchema.safeParse({ ...valid, title }).success;
    expect(t('   ')).toBe(false);
    expect(t('a')).toBe(true);
    expect(t('a'.repeat(200))).toBe(true);
    expect(t('a'.repeat(201))).toBe(false);
  });

  it('TC-1.1-03 summary keeps inner line breaks, bounds 5000, rejects blank', () => {
    const s = (summary: string) => declareIncidentSchema.safeParse({ ...valid, summary });
    const trimmed = s('  line1\nline2  ');
    expect(trimmed.success && trimmed.data.summary).toBe('line1\nline2');
    expect(s('a'.repeat(5000)).success).toBe(true);
    expect(s('a'.repeat(5001)).success).toBe(false);
    expect(s('     ').success).toBe(false);
  });

  it('TC-1.1-04 serviceIds: 0 rejected, 1 and 20 accepted, 21 rejected', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => uuid(i + 1));
    const s = (serviceIds: string[]) => declareIncidentSchema.safeParse({ ...valid, serviceIds }).success;
    expect(s([])).toBe(false);
    expect(s(ids(1))).toBe(true);
    expect(s(ids(20))).toBe(true);
    expect(s(ids(21))).toBe(false);
  });

  it('TC-1.1-05 serviceIds: duplicates and non-UUIDs are rejected', () => {
    expect(declareIncidentSchema.safeParse({ ...valid, serviceIds: [A, A] }).success).toBe(false);
    expect(declareIncidentSchema.safeParse({ ...valid, serviceIds: ['abc'] }).success).toBe(false);
  });

  it('TC-1.1-06 severity: SEV5 and lower-case are rejected', () => {
    expect(declareIncidentSchema.safeParse({ ...valid, severity: 'SEV5' }).success).toBe(false);
    expect(declareIncidentSchema.safeParse({ ...valid, severity: 'sev1' }).success).toBe(false);
  });
});

describe('note on severity and status changes', () => {
  it('TC-1.1-07 note of 1000 chars is accepted, 1001 rejected', () => {
    for (const [schema, base] of [
      [changeSeveritySchema, { severity: 'SEV1' }],
      [changeStatusSchema, { status: 'IDENTIFIED' }],
    ] as const) {
      expect(schema.safeParse({ ...base, note: 'n'.repeat(1000) }).success).toBe(true);
      expect(schema.safeParse({ ...base, note: 'n'.repeat(1001) }).success).toBe(false);
      expect(schema.safeParse(base).success).toBe(true);
    }
  });
});

describe('updateIncidentSchema', () => {
  it('TC-1.1-08 needs at least one of title and summary', () => {
    expect(updateIncidentSchema.safeParse({}).success).toBe(false);
    expect(updateIncidentSchema.safeParse({ title: 'x' }).success).toBe(true);
    expect(updateIncidentSchema.safeParse({ summary: 'x' }).success).toBe(true);
  });
});

describe('incidentListQuerySchema', () => {
  it('TC-1.1-09 single and repeated values become arrays', () => {
    expect(incidentListQuerySchema.parse({ status: 'RESOLVED' }).status).toEqual(['RESOLVED']);
    expect(incidentListQuerySchema.parse({ status: ['INVESTIGATING', 'IDENTIFIED'] }).status).toEqual([
      'INVESTIGATING',
      'IDENTIFIED',
    ]);
    expect(incidentListQuerySchema.parse({ serviceId: A }).serviceId).toEqual([A]);
    expect(incidentListQuerySchema.parse({ severity: 'SEV1' }).severity).toEqual(['SEV1']);
  });

  it('TC-1.1-10 unknown status and unknown sort are rejected', () => {
    expect(incidentListQuerySchema.safeParse({ status: 'OPEN' }).success).toBe(false);
    expect(incidentListQuerySchema.safeParse({ sort: 'title:asc' }).success).toBe(false);
    expect(incidentListQuerySchema.safeParse({ serviceId: 'abc' }).success).toBe(false);
    expect(incidentListQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
  });

  it('TC-1.1-11 defaults: newest first, page 1, 20 per page', () => {
    const q = incidentListQuerySchema.parse({});
    expect(q).toMatchObject({ sort: 'createdAt:desc', page: 1, pageSize: 20 });
    expect(q.status).toBeUndefined();
  });
});

describe('incidentRefSchema', () => {
  it('TC-1.1-12 accepts UUID and INC-n in any case, rejects the rest', () => {
    const ok = (v: string) => incidentRefSchema.safeParse(v).success;
    expect(ok(A)).toBe(true);
    expect(ok('INC-0042')).toBe(true);
    expect(ok('inc-42')).toBe(true);
    expect(ok('INC-')).toBe(false);
    expect(ok('42')).toBe(false);
    expect(ok('INC-4x')).toBe(false);
    expect(ok('INC-0')).toBe(false);
    expect(ok('INC-99999999999')).toBe(false);
  });
});

describe('service schemas', () => {
  const svc = { name: 'Checkout API', owningTeam: 'Payments' };

  it('TC-1.1-13 name 100 accepted, 101 rejected; owningTeam required; description max 1000', () => {
    expect(createServiceSchema.safeParse({ ...svc, name: 'n'.repeat(100) }).success).toBe(true);
    expect(createServiceSchema.safeParse({ ...svc, name: 'n'.repeat(101) }).success).toBe(false);
    expect(createServiceSchema.safeParse({ name: 'x' }).success).toBe(false);
    expect(createServiceSchema.safeParse({ ...svc, description: 'd'.repeat(1000) }).success).toBe(true);
    expect(createServiceSchema.safeParse({ ...svc, description: 'd'.repeat(1001) }).success).toBe(false);
  });

  it('TC-1.1-14 updateServiceSchema rejects an empty body, accepts any single field', () => {
    expect(updateServiceSchema.safeParse({}).success).toBe(false);
    expect(updateServiceSchema.safeParse({ owningTeam: 'Core' }).success).toBe(true);
    expect(updateServiceSchema.safeParse({ description: '' }).success).toBe(true);
  });

  it('TC-1.1-15 serviceListQuerySchema defaults to ACTIVE', () => {
    expect(serviceListQuerySchema.parse({}).status).toBe('ACTIVE');
    expect(serviceListQuerySchema.parse({ status: 'ALL' }).status).toBe('ALL');
    expect(serviceListQuerySchema.safeParse({ status: 'DELETED' }).success).toBe(false);
  });
});
