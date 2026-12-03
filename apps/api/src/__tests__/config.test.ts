import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../config';

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  SESSION_SECRET: 'x'.repeat(32),
  WEB_ORIGIN: 'http://localhost:5173',
};

describe('loadConfig', () => {
  it('TC-0.5-06 throws a ConfigError naming DATABASE_URL when it is missing', () => {
    const { DATABASE_URL: _omit, ...env } = valid;
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(/DATABASE_URL/);
  });

  it('applies defaults and strips a trailing slash from WEB_ORIGIN', () => {
    const config = loadConfig({ ...valid, WEB_ORIGIN: 'http://localhost:5173/' });
    expect(config).toMatchObject({ nodeEnv: 'development', port: 3000, webOrigin: 'http://localhost:5173' });
  });

  it('rejects a short SESSION_SECRET and an invalid NODE_ENV', () => {
    expect(() => loadConfig({ ...valid, SESSION_SECRET: 'short' })).toThrow(/SESSION_SECRET/);
    expect(() => loadConfig({ ...valid, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });
});
