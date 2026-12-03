import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { z } from 'zod';
import { validate } from '../common/validate';
import { createTestApp } from '../../test/helpers/app';
import { disconnect } from '../../test/helpers/db';

const { app } = createTestApp({
  extraRoutes: (api) => {
    api.get('/test/boom', () => {
      throw new Error('database password is hunter2');
    });
    api.post('/test/validated', validate({ body: z.object({ email: z.string().email() }) }), (req, res) => {
      res.json(req.validated?.body);
    });
  },
});

afterAll(disconnect);

describe('API shell', () => {
  it('TC-0.5-01 GET /api/v1/health works without a session and reaches the DB', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', db: 'up' });
  });

  it('TC-0.5-02 unknown route returns 404 NOT_FOUND in the standard shape', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: expect.any(String), details: {} },
    });
  });

  it('TC-0.5-03 a thrown plain Error becomes a generic 500 without a stack trace', async () => {
    const res = await request(app).get('/api/v1/test/boom');
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(res.body.error.message).toBe('Internal server error');
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('hunter2');
    expect(text).not.toContain('at ');
    expect(text).not.toContain('stack');
  });

  it('TC-0.5-04 validate() returns 400 VALIDATION_ERROR naming the bad field', async () => {
    const res = await request(app).post('/api/v1/test/validated').send({ email: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.issues).toEqual([expect.objectContaining({ path: 'email' })]);
  });

  it('TC-0.5-04b validate() passes a valid body through', async () => {
    const res = await request(app).post('/api/v1/test/validated').send({ email: 'a@b.test' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ email: 'a@b.test' });
  });

  it('malformed JSON body returns 400 VALIDATION_ERROR', async () => {
    const res = await request(app)
      .post('/api/v1/test/validated')
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TC-0.5-05 generates a request ID, or echoes the one sent', async () => {
    const generated = await request(app).get('/api/v1/health');
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);

    const echoed = await request(app).get('/api/v1/health').set('X-Request-Id', 'abc');
    expect(echoed.headers['x-request-id']).toBe('abc');
  });
});
