import { describe, expect, it } from 'vitest';
import { paginationQuerySchema } from '../pagination.js';

describe('paginationQuerySchema', () => {
  it('TC-0.2-01 defaults to page 1, pageSize 20', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
  });

  it('TC-0.2-02 coerces string numbers', () => {
    expect(paginationQuerySchema.parse({ page: '2', pageSize: '50' })).toEqual({ page: 2, pageSize: 50 });
  });

  it('TC-0.2-03 rejects pageSize 0, pageSize 101 and page 0', () => {
    expect(paginationQuerySchema.safeParse({ pageSize: 0 }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ page: 0 }).success).toBe(false);
  });

  it('TC-0.2-04 accepts pageSize 100', () => {
    expect(paginationQuerySchema.parse({ pageSize: 100 }).pageSize).toBe(100);
  });
});
