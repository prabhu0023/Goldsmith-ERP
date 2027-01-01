import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  DEFAULT_API_PORT,
  DEFAULT_GMAIL_MAX_MESSAGES,
  DEFAULT_GMAIL_POLL_MINUTES,
  ENV_VARS,
  loadConfig,
  parseWhatsAppSenders,
} from '../src/config.js';

const valid = {
  APP_ENV: 'development',
  APP_URL: 'http://localhost:3000',
  SESSION_SECRET: 'test-only-session-secret-0123456789abcdef',
};

describe('loadConfig', () => {
  it('reads a valid environment and defaults the port', () => {
    const c = loadConfig(valid);
    expect(c.appEnv).toBe('development');
    expect(c.port).toBe(DEFAULT_API_PORT);
    expect(c.databaseUrl).toBeUndefined();
  });

  it('defaults the maximum request body to 102400 bytes and reads a set value', () => {
    expect(loadConfig(valid).maxBodyBytes).toBe(102400);
    expect(loadConfig({ ...valid, API_MAX_BODY_BYTES: '2048' }).maxBodyBytes).toBe(2048);
  });

  it.each(['0', '-5', '1.5', 'lots'])('names API_MAX_BODY_BYTES when it is %s', (bad) => {
    expect(() => loadConfig({ ...valid, API_MAX_BODY_BYTES: bad })).toThrow(
      'API_MAX_BODY_BYTES must be a positive integer',
    );
  });

  it('defaults the idempotency retention to 24 hours and reads a set value', () => {
    expect(loadConfig(valid).idempotencyRetentionHours).toBe(24);
    expect(loadConfig({ ...valid, IDEMPOTENCY_RETENTION_HOURS: '72' }).idempotencyRetentionHours).toBe(72);
  });
  it.each(['0', '-1', '2.5', 'a day'])('names IDEMPOTENCY_RETENTION_HOURS when it is %s', (bad) => {
    expect(() => loadConfig({ ...valid, IDEMPOTENCY_RETENTION_HOURS: bad })).toThrow(
      'IDEMPOTENCY_RETENTION_HOURS must be a positive integer',
    );
  });
  it('defaults the database pool timeouts to 5000 ms connect and 30000 ms query, and reads set values', () => {
    expect(loadConfig(valid)).toMatchObject({ databaseConnectTimeoutMs: 5000, databaseQueryTimeoutMs: 30000 });
    expect(
      loadConfig({ ...valid, DATABASE_CONNECT_TIMEOUT_MS: '1500', DATABASE_QUERY_TIMEOUT_MS: '8000' }),
    ).toMatchObject({ databaseConnectTimeoutMs: 1500, databaseQueryTimeoutMs: 8000 });
  });
  it.each(['DATABASE_CONNECT_TIMEOUT_MS', 'DATABASE_QUERY_TIMEOUT_MS'])('names %s when it is not a positive integer', (name) => {
    for (const bad of ['0', '-1', '2.5', 'soon']) {
      expect(() => loadConfig({ ...valid, [name]: bad })).toThrow(`${name} must be a positive integer (milliseconds)`);
    }
  });
  it('runs the job scheduler every 15000 ms by default and reads set values (EP-10)', () => {
    expect(loadConfig(valid)).toMatchObject({ jobsEnabled: true, jobsPollIntervalMs: 15000 });
    expect(loadConfig({ ...valid, JOBS_ENABLED: 'false', JOBS_POLL_INTERVAL_MS: '1000' })).toMatchObject({
      jobsEnabled: false,
      jobsPollIntervalMs: 1000,
    });
    expect(loadConfig({ ...valid, JOBS_ENABLED: 'true', JOBS_POLL_INTERVAL_MS: '60000' })).toMatchObject({
      jobsEnabled: true,
      jobsPollIntervalMs: 60000,
    });
  });
  it.each(['maybe', 'yes', '1', 'FALSE'])('names JOBS_ENABLED when it is %s', (bad) => {
    expect(() => loadConfig({ ...valid, JOBS_ENABLED: bad })).toThrow('JOBS_ENABLED must be true or false');
  });
  it.each(['0', '500', '70000', '1500.5', 'abc'])('names JOBS_POLL_INTERVAL_MS when it is %s', (bad) => {
    expect(() => loadConfig({ ...valid, JOBS_POLL_INTERVAL_MS: bad })).toThrow(
      'JOBS_POLL_INTERVAL_MS must be an integer between 1000 and 60000 (milliseconds)',
    );
  });
  it('defaults the sign-in settings (EP-04) and reads set values', () => {
    expect(loadConfig(valid)).toMatchObject({
      accountEmailMode: 'stub',
      sessionIdleMinutes: 720,
      authLimits: { windowMinutes: 15, signInPerPhone: 10, signInPerDevice: 30, resetPerPhone: 3, resetPerDevice: 10 },
    });
    expect(loadConfig({ ...valid, APP_ENV: 'staging' }).accountEmailMode).toBe('stub');
    expect(loadConfig({ ...valid, APP_ENV: 'production' }).accountEmailMode).toBe('disabled');
    expect(
      loadConfig({
        ...valid,
        ACCOUNT_EMAIL_MODE: 'stub',
        SESSION_IDLE_MINUTES: '60',
        AUTH_RATE_WINDOW_MINUTES: '5',
        AUTH_SIGN_IN_PER_PHONE: '4',
        AUTH_SIGN_IN_PER_DEVICE: '8',
        AUTH_RESET_PER_PHONE: '1',
        AUTH_RESET_PER_DEVICE: '2',
      }),
    ).toMatchObject({
      accountEmailMode: 'stub',
      sessionIdleMinutes: 60,
      authLimits: { windowMinutes: 5, signInPerPhone: 4, signInPerDevice: 8, resetPerPhone: 1, resetPerDevice: 2 },
    });
  });
  it.each([
    'SESSION_IDLE_MINUTES',
    'AUTH_RATE_WINDOW_MINUTES',
    'AUTH_SIGN_IN_PER_PHONE',
    'AUTH_SIGN_IN_PER_DEVICE',
    'AUTH_RESET_PER_PHONE',
    'AUTH_RESET_PER_DEVICE',
  ])('names %s when it is not a positive integer', (name) => {
    for (const bad of ['0', '-1', '2.5', 'often']) {
      expect(() => loadConfig({ ...valid, [name]: bad })).toThrow(`${name} must be a positive integer`);
    }
  });
  it('defaults the general API limit (EP-39-S3) to 60 s, 300 per user, 1200 per address and reads set values', () => {
    expect(loadConfig(valid).apiRateLimits).toEqual({ windowSeconds: 60, perUser: 300, perAddress: 1200 });
    expect(
      loadConfig({ ...valid, API_RATE_WINDOW_SECONDS: '30', API_RATE_PER_USER: '5', API_RATE_PER_ADDRESS: '9' })
        .apiRateLimits,
    ).toEqual({ windowSeconds: 30, perUser: 5, perAddress: 9 });
  });
  it.each(['API_RATE_WINDOW_SECONDS', 'API_RATE_PER_USER', 'API_RATE_PER_ADDRESS'])(
    'names %s when it is not a positive integer',
    (name) => {
      for (const bad of ['0', '-1', '2.5', 'many']) {
        expect(() => loadConfig({ ...valid, [name]: bad })).toThrow(`${name} must be a positive integer`);
      }
    },
  );
  it('defaults the edit-token limits (EP-25-S9) to 3 tries, 3 per proposal, 10 per owner in 15 minutes and reads set values', () => {
    expect(loadConfig(valid).editTokenLimits).toEqual({ maxAttempts: 3, perProposal: 3, perOwner: 10, windowMinutes: 15 });
    expect(
      loadConfig({
        ...valid,
        EDIT_TOKEN_MAX_ATTEMPTS: '5',
        EDIT_TOKEN_PER_PROPOSAL: '2',
        EDIT_TOKEN_PER_OWNER: '4',
        EDIT_TOKEN_WINDOW_MINUTES: '30',
      }).editTokenLimits,
    ).toEqual({ maxAttempts: 5, perProposal: 2, perOwner: 4, windowMinutes: 30 });
  });
  it.each(['EDIT_TOKEN_MAX_ATTEMPTS', 'EDIT_TOKEN_PER_PROPOSAL', 'EDIT_TOKEN_PER_OWNER', 'EDIT_TOKEN_WINDOW_MINUTES'])(
    'names %s when it is not a positive integer',
    (name) => {
      for (const bad of ['0', '-1', '2.5', 'many']) {
        expect(() => loadConfig({ ...valid, [name]: bad })).toThrow(`${name} must be a positive integer`);
      }
    },
  );
  it('defaults the access review interval (EP-39-S12) to 90 days and refuses a non-positive value', () => {
    expect(loadConfig(valid).accessReviewIntervalDays).toBe(90);
    expect(loadConfig({ ...valid, ACCESS_REVIEW_INTERVAL_DAYS: '30' }).accessReviewIntervalDays).toBe(30);
    for (const bad of ['0', '-1', '2.5', 'many']) {
      expect(() => loadConfig({ ...valid, ACCESS_REVIEW_INTERVAL_DAYS: bad })).toThrow(
        'ACCESS_REVIEW_INTERVAL_DAYS must be a positive integer',
      );
    }
  });
  it('defaults the WhatsApp opt-out words (EP-39-S5) to STOP and reads a comma list', () => {
    expect(loadConfig(valid).whatsappOptOutWords).toEqual(['STOP']);
    expect(loadConfig({ ...valid, WHATSAPP_OPT_OUT_WORDS: ' STOP , Unsubscribe,' }).whatsappOptOutWords).toEqual([
      'STOP',
      'Unsubscribe',
    ]);
    expect(() => loadConfig({ ...valid, WHATSAPP_OPT_OUT_WORDS: ' , ' })).toThrow('WHATSAPP_OPT_OUT_WORDS must list at least one word');
  });
  it('defaults the storage and file settings (EP-09) and reads set values', () => {
    expect(loadConfig(valid)).toMatchObject({
      storageEndpoint: undefined,
      storageRegion: 'us-east-1',
      fileMaxBytes: 10485760,
      fileLinkTtlSeconds: 900,
      fileRetentionPoDays: 365,
      fileRetentionStandardDays: undefined,
    });
    expect(
      loadConfig({
        ...valid,
        STORAGE_ENDPOINT: 'http://localhost:8333',
        STORAGE_REGION: 'ap-south-1',
        FILE_MAX_BYTES: '2048',
        FILE_LINK_TTL_SECONDS: '5',
        FILE_RETENTION_PO_DAYS: '30',
        FILE_RETENTION_STANDARD_DAYS: '3650',
      }),
    ).toMatchObject({
      storageEndpoint: 'http://localhost:8333',
      storageRegion: 'ap-south-1',
      fileMaxBytes: 2048,
      fileLinkTtlSeconds: 5,
      fileRetentionPoDays: 30,
      fileRetentionStandardDays: 3650,
    });
  });
  it.each(['FILE_MAX_BYTES', 'FILE_LINK_TTL_SECONDS', 'FILE_RETENTION_PO_DAYS', 'FILE_RETENTION_STANDARD_DAYS'])(
    'names %s when it is not a positive integer',
    (name) => {
      for (const bad of ['0', '-1', '2.5', 'lots']) {
        expect(() => loadConfig({ ...valid, [name]: bad })).toThrow(`${name} must be a positive integer`);
      }
    },
  );
  it('names STORAGE_ENDPOINT when it is not an absolute URL', () => {
    expect(() => loadConfig({ ...valid, STORAGE_ENDPOINT: 'not a url' })).toThrow(
      'STORAGE_ENDPOINT must be an absolute URL',
    );
  });
  it('refuses an unknown ACCOUNT_EMAIL_MODE', () => {
    expect(() => loadConfig({ ...valid, ACCOUNT_EMAIL_MODE: 'smtp' })).toThrow('ACCOUNT_EMAIL_MODE must be stub, gmail or unset');
  });
  it('S4 AC2: refuses ACCOUNT_EMAIL_MODE=stub in production', () => {
    expect(() => loadConfig({ ...valid, APP_ENV: 'production', ACCOUNT_EMAIL_MODE: 'stub' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...valid, APP_ENV: 'production', ACCOUNT_EMAIL_MODE: 'stub' })).toThrow(
      'ACCOUNT_EMAIL_MODE=stub is not allowed in production',
    );
  });
  it('names every missing required variable', () => {
    const err = (() => {
      try {
        loadConfig({ APP_ENV: 'development', SESSION_SECRET: '' });
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(ConfigError);
    expect((err as ConfigError).message).toContain('APP_URL is required');
    expect((err as ConfigError).message).toContain('SESSION_SECRET is required');
  });

  it('rejects bad values without printing them', () => {
    const secret = 'short-secret';
    try {
      loadConfig({ ...valid, APP_ENV: 'prod', SESSION_SECRET: secret, API_PORT: 'abc' });
      expect.unreachable();
    } catch (e) {
      const msg = (e as Error).message;
      expect(msg).toContain('APP_ENV must be one of');
      expect(msg).toContain('SESSION_SECRET must be at least');
      expect(msg).toContain('API_PORT must be an integer');
      expect(msg).not.toContain(secret);
    }
  });
});

describe('.env.example', () => {
  const example = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
  const entries = new Map(
    example
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => {
        const eq = line.indexOf('=');
        return [line.slice(0, eq).trim(), line.slice(eq + 1).trim()] as const;
      }),
  );

  it.each(ENV_VARS.map((v) => v.name))('documents %s, which packages/api/src/config.ts reads', (name) => {
    expect(entries.has(name), `${name} is read by packages/api/src/config.ts but missing from .env.example`).toBe(
      true,
    );
  });

  it('holds no values, only names', () => {
    const filled = [...entries].filter(([, value]) => value !== '' && value !== '""').map(([name]) => name);
    expect(filled, 'these variables have a value in .env.example').toEqual([]);
  });
});
describe('WhatsApp configuration (EP-12-S1)', () => {
  // Distinctive fake values: a message that printed any of them would fail the checks below.
  const meta = {
    WHATSAPP_DELIVERY_MODE: 'whatsapp',
    WHATSAPP_BUSINESS_ACCOUNT_ID: 'fake-waba-7731',
    WHATSAPP_PHONE_NUMBER_ID: 'fake-pn-1001',
    WHATSAPP_ACCESS_TOKEN: 'fake-access-token-zq81',
    WHATSAPP_APP_SECRET: 'fake-app-secret-kw42',
    WHATSAPP_VERIFY_TOKEN: 'fake-verify-token-pp09',
    WHATSAPP_SENDERS: 'Sanjay Seth|+919841033333|fake-pn-1001; Shop desk|+919800000002|fake-pn-1002',
  };
  const problemsOf = (env: Record<string, string>): string => {
    try {
      loadConfig(env);
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      return (e as Error).message;
    }
    return expect.unreachable('loadConfig should have refused');
  };
  it('defaults to the stub outside production and to disabled in production; STOP is the opt-out keyword', () => {
    expect(loadConfig(valid).whatsappMode).toBe('stub');
    expect(loadConfig({ ...valid, APP_ENV: 'staging' }).whatsappMode).toBe('stub');
    expect(loadConfig({ ...valid, APP_ENV: 'production' }).whatsappMode).toBe('disabled');
    expect(loadConfig(valid).whatsapp).toBeUndefined();
    expect(loadConfig(valid).whatsappOptOutKeywords).toEqual(['STOP']);
    expect(loadConfig({ ...valid, WHATSAPP_OPT_OUT_KEYWORDS: 'STOP, Unsubscribe' }).whatsappOptOutKeywords).toEqual([
      'STOP',
      'Unsubscribe',
    ]);
  });
  it('refuses the stub in production and an unknown mode', () => {
    expect(problemsOf({ ...valid, APP_ENV: 'production', WHATSAPP_DELIVERY_MODE: 'stub' })).toContain(
      'WHATSAPP_DELIVERY_MODE=stub is not allowed in production',
    );
    expect(problemsOf({ ...valid, WHATSAPP_DELIVERY_MODE: 'twilio' })).toContain(
      'WHATSAPP_DELIVERY_MODE must be stub, whatsapp or unset',
    );
  });
  it('AC1: whatsapp mode reads every provider variable and the sender list', () => {
    const c = loadConfig({ ...valid, APP_ENV: 'staging', ...meta });
    expect(c.whatsappMode).toBe('whatsapp');
    expect(c.whatsapp).toEqual({
      businessAccountId: 'fake-waba-7731',
      phoneNumberId: 'fake-pn-1001',
      accessToken: 'fake-access-token-zq81',
      appSecret: 'fake-app-secret-kw42',
      verifyToken: 'fake-verify-token-pp09',
      apiBaseUrl: 'https://graph.facebook.com/v21.0',
      senders: [
        { displayName: 'Sanjay Seth', phoneE164: '+919841033333', providerAccountRef: 'fake-pn-1001' },
        { displayName: 'Shop desk', phoneE164: '+919800000002', providerAccountRef: 'fake-pn-1002' },
      ],
      optOutKeywords: ['STOP'],
    });
    expect(loadConfig({ ...valid, ...meta, WHATSAPP_API_BASE_URL: 'http://127.0.0.1:9/v21.0/' }).whatsapp?.apiBaseUrl).toBe(
      'http://127.0.0.1:9/v21.0',
    );
  });
  it('AC2: production without the access token refuses to start, naming the variable and no value', () => {
    const { WHATSAPP_ACCESS_TOKEN: _omitted, ...withoutToken } = meta;
    const msg = problemsOf({ ...valid, APP_ENV: 'production', ...withoutToken });
    expect(msg).toContain('WHATSAPP_ACCESS_TOKEN is required when WHATSAPP_DELIVERY_MODE=whatsapp');
    for (const value of Object.values(meta)) if (value !== 'whatsapp') expect(msg).not.toContain(value);
    expect(msg).not.toContain(valid.SESSION_SECRET);
  });
  it.each([
    'WHATSAPP_BUSINESS_ACCOUNT_ID',
    'WHATSAPP_PHONE_NUMBER_ID',
    'WHATSAPP_ACCESS_TOKEN',
    'WHATSAPP_APP_SECRET',
    'WHATSAPP_VERIFY_TOKEN',
    'WHATSAPP_SENDERS',
  ] as const)('names %s when it is missing in whatsapp mode, and prints no value', (name) => {
    const msg = problemsOf({ ...valid, ...meta, [name]: '' });
    expect(msg).toContain(`${name} is required when WHATSAPP_DELIVERY_MODE=whatsapp`);
    for (const value of Object.values(meta)) if (value !== 'whatsapp') expect(msg).not.toContain(value);
  });
  it('AC5: refuses a malformed sender list and a default sender that is not in it', () => {
    expect(problemsOf({ ...valid, ...meta, WHATSAPP_SENDERS: 'Sanjay Seth|9841033333|fake-pn-1001' })).toContain(
      'WHATSAPP_SENDERS must list entries as Name|+phone|phone number id separated by ;',
    );
    expect(problemsOf({ ...valid, ...meta, WHATSAPP_PHONE_NUMBER_ID: 'fake-pn-9999' })).toContain(
      'WHATSAPP_PHONE_NUMBER_ID must be the phone number id of one entry in WHATSAPP_SENDERS',
    );
    expect(problemsOf({ ...valid, ...meta, WHATSAPP_API_BASE_URL: 'graph api' })).toContain(
      'WHATSAPP_API_BASE_URL must be an absolute URL',
    );
  });
  it('parses sender entries separated by ; and ignores a trailing separator', () => {
    expect(parseWhatsAppSenders('Shop|+919800000002|pn-2;')).toEqual([
      { displayName: 'Shop', phoneE164: '+919800000002', providerAccountRef: 'pn-2' },
    ]);
    expect(parseWhatsAppSenders('Shop|+919800000002')).toBeNull();
    expect(parseWhatsAppSenders(' ; ')).toBeNull();
  });
});
describe('Email intake configuration (EP-29-S2)', () => {
  // Distinctive fake values: a message that printed any of them would fail the checks below.
  const ses = {
    EMAIL_INTAKE_MODE: 'ses',
    EMAIL_INBOX_ADDRESS: 'fake-inbox-q7@jgd.example',
    EMAIL_INTAKE_SNS_TOPIC_ARN: 'arn:aws:sns:ap-south-1:000000000000:fake-topic-x3',
    EMAIL_INTAKE_BUCKET: 'fake-bucket-m5',
  };
  const problemsOf = (env: Record<string, string>): string => {
    try {
      loadConfig(env);
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      return (e as Error).message;
    }
    return expect.unreachable('loadConfig should have refused');
  };
  it('is off when EMAIL_INTAKE_MODE is unset, and the api starts without any EMAIL_* variable', () => {
    const c = loadConfig(valid);
    expect(c.emailIntakeMode).toBe('off');
    expect(c.emailIntake).toBeUndefined();
    expect(loadConfig({ ...valid, APP_ENV: 'production' }).emailIntakeMode).toBe('off');
  });
  it('ses mode reads the inbox, topic and bucket, with the region defaulting to ap-south-1', () => {
    expect(loadConfig({ ...valid, ...ses }).emailIntake).toEqual({
      inboxAddress: 'fake-inbox-q7@jgd.example',
      snsTopicArn: 'arn:aws:sns:ap-south-1:000000000000:fake-topic-x3',
      bucket: 'fake-bucket-m5',
      region: 'ap-south-1',
    });
    expect(loadConfig({ ...valid, ...ses, EMAIL_INTAKE_REGION: 'eu-west-1' }).emailIntake?.region).toBe('eu-west-1');
    expect(loadConfig({ ...valid, ...ses }).emailIntakeMode).toBe('ses');
  });
  it.each(['EMAIL_INBOX_ADDRESS', 'EMAIL_INTAKE_SNS_TOPIC_ARN', 'EMAIL_INTAKE_BUCKET'] as const)(
    'names %s when it is missing in ses mode, and prints no value',
    (name) => {
      const msg = problemsOf({ ...valid, ...ses, [name]: '' });
      expect(msg).toContain(`${name} is required when EMAIL_INTAKE_MODE=ses`);
      for (const value of Object.values(ses)) if (value !== 'ses') expect(msg).not.toContain(value);
    },
  );
  it('refuses any other mode', () => {
    expect(problemsOf({ ...valid, EMAIL_INTAKE_MODE: 'imap' })).toContain('EMAIL_INTAKE_MODE must be ses or unset');
  });
});
describe('Gmail lead intake configuration', () => {
  // Distinctive fake values: a message that printed any of them would fail the checks below.
  const gmail = {
    GMAIL_INTAKE_MODE: 'gmail',
    GMAIL_INTAKE_ADDRESS: 'Fake-Shop-Q7@jgd.example',
    GMAIL_INTAKE_CLIENT_ID: 'fake-client-id-m5.apps.example',
    GMAIL_INTAKE_CLIENT_SECRET: 'fake-client-secret-x3',
    GMAIL_INTAKE_REFRESH_TOKEN: 'fake-refresh-token-k9',
  };
  const problemsOf = (env: Record<string, string>): string => {
    try {
      loadConfig(env);
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      return (e as Error).message;
    }
    return expect.unreachable('loadConfig should have refused');
  };
  it('is off when GMAIL_INTAKE_MODE is unset, and the api starts without any GMAIL_INTAKE_* variable', () => {
    const c = loadConfig(valid);
    expect(c.gmailIntakeMode).toBe('off');
    expect(c.gmailIntake).toBeUndefined();
    expect(loadConfig({ ...valid, APP_ENV: 'production' }).gmailIntakeMode).toBe('off');
  });
  it('gmail mode reads the credentials with the defaults of 15 minutes and 50 messages, and lower-cases the address', () => {
    const c = loadConfig({ ...valid, ...gmail });
    expect(c.gmailIntakeMode).toBe('gmail');
    expect(c.gmailIntake).toEqual({
      address: 'fake-shop-q7@jgd.example',
      clientId: 'fake-client-id-m5.apps.example',
      clientSecret: 'fake-client-secret-x3',
      refreshToken: 'fake-refresh-token-k9',
      pollMinutes: 15,
      maxMessages: 50,
    });
    expect(DEFAULT_GMAIL_POLL_MINUTES).toBe(15);
    expect(DEFAULT_GMAIL_MAX_MESSAGES).toBe(50);
  });
  it('reads the poll minutes, the message count and the keywords', () => {
    const c = loadConfig({
      ...valid,
      ...gmail,
      GMAIL_INTAKE_POLL_MINUTES: '5',
      GMAIL_INTAKE_MAX_MESSAGES: '200',
      GMAIL_INTAKE_KEYWORDS: ' order, , custom ring ',
    });
    expect(c.gmailIntake).toMatchObject({ pollMinutes: 5, maxMessages: 200, keywords: ['order', 'custom ring'] });
  });
  it.each(['GMAIL_INTAKE_ADDRESS', 'GMAIL_INTAKE_CLIENT_ID', 'GMAIL_INTAKE_CLIENT_SECRET', 'GMAIL_INTAKE_REFRESH_TOKEN'] as const)(
    'names %s when it is missing in gmail mode, and prints no value',
    (name) => {
      const msg = problemsOf({ ...valid, ...gmail, [name]: '' });
      expect(msg).toContain(`${name} is required when GMAIL_INTAKE_MODE=gmail`);
      for (const value of Object.values(gmail)) if (value !== 'gmail') expect(msg.toLowerCase()).not.toContain(value.toLowerCase());
    },
  );
  it('names every missing variable together', () => {
    const msg = problemsOf({ ...valid, GMAIL_INTAKE_MODE: 'gmail' });
    for (const name of ['GMAIL_INTAKE_ADDRESS', 'GMAIL_INTAKE_CLIENT_ID', 'GMAIL_INTAKE_CLIENT_SECRET', 'GMAIL_INTAKE_REFRESH_TOKEN']) {
      expect(msg).toContain(`${name} is required when GMAIL_INTAKE_MODE=gmail`);
    }
  });
  it('refuses any other mode', () => {
    expect(problemsOf({ ...valid, GMAIL_INTAKE_MODE: 'imap' })).toContain('GMAIL_INTAKE_MODE must be gmail or unset');
  });
  it.each(['0', '1441', '1.5', 'often', '-3'])('refuses GMAIL_INTAKE_POLL_MINUTES=%s', (bad) => {
    const msg = problemsOf({ ...valid, ...gmail, GMAIL_INTAKE_POLL_MINUTES: bad });
    expect(msg).toContain('GMAIL_INTAKE_POLL_MINUTES must be an integer between 1 and 1440');
  });
  it.each(['0', '201', '2.5', 'many'])('refuses GMAIL_INTAKE_MAX_MESSAGES=%s', (bad) => {
    const msg = problemsOf({ ...valid, ...gmail, GMAIL_INTAKE_MAX_MESSAGES: bad });
    expect(msg).toContain('GMAIL_INTAKE_MAX_MESSAGES must be an integer between 1 and 200');
  });
  it('accepts the range ends', () => {
    expect(loadConfig({ ...valid, ...gmail, GMAIL_INTAKE_POLL_MINUTES: '1', GMAIL_INTAKE_MAX_MESSAGES: '1' }).gmailIntake).toMatchObject({
      pollMinutes: 1,
      maxMessages: 1,
    });
    expect(loadConfig({ ...valid, ...gmail, GMAIL_INTAKE_POLL_MINUTES: '1440' }).gmailIntake?.pollMinutes).toBe(1440);
  });
  it('refuses a keyword list with no keyword and an address that is not an email address', () => {
    expect(problemsOf({ ...valid, ...gmail, GMAIL_INTAKE_KEYWORDS: ' , ' })).toContain(
      'GMAIL_INTAKE_KEYWORDS must list at least one keyword',
    );
    expect(problemsOf({ ...valid, ...gmail, GMAIL_INTAKE_ADDRESS: 'not an address' })).toContain(
      'GMAIL_INTAKE_ADDRESS must be an email address',
    );
  });
  it('leaves the outgoing-mail variables GMAIL_USER and GMAIL_APP_PASSWORD alone', () => {
    const c = loadConfig({ ...valid, ...gmail, ACCOUNT_EMAIL_MODE: 'stub' });
    expect(c.gmail).toBeUndefined();
    expect(c.accountEmailMode).toBe('stub');
  });
});
