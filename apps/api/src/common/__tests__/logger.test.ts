import { describe, expect, it } from 'vitest';
import { createCapturingLogger } from '../../../test/helpers/app';

describe('logger redaction', () => {
  it('TC-0.5-07 redacts password, newPassword and cookie values', () => {
    const { logger, logs } = createCapturingLogger();
    logger.info(
      {
        password: 'p-secret',
        newPassword: 'n-secret',
        cookie: 'sid-secret',
        body: { temporaryPassword: 't-secret' },
      },
      'hello',
    );
    const text = logs.text();
    expect(text).toContain('[Redacted]');
    for (const secret of ['p-secret', 'n-secret', 'sid-secret', 't-secret']) {
      expect(text).not.toContain(secret);
    }
  });

  it('redacts cookie and set-cookie headers', () => {
    const { logger, logs } = createCapturingLogger();
    logger.info({
      req: { headers: { cookie: 'im.sid=abc' } },
      res: { headers: { 'set-cookie': 'im.sid=def' } },
    });
    expect(logs.text()).not.toContain('im.sid=abc');
    expect(logs.text()).not.toContain('im.sid=def');
  });
});
