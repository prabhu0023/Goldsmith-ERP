/**
 * The only place the api reads configuration. Every value comes from environment variables
 * (set by the host in staging and production, or loaded from the git-ignored local `.env` by
 * `npm run dev`). Values are never logged; errors name the variable, not its value.
 *
 * Every variable listed here must also appear in the root `.env.example` (a test enforces it).
 */
import { DEFAULT_API_PORT, laneApiPort, laneDatabaseUrl, readLane } from './lane.js';

export { DEFAULT_API_PORT };

export const APP_ENVS = ['development', 'staging', 'production'] as const;
export type AppEnv = (typeof APP_ENVS)[number];

export interface EnvVarSpec {
  name: string;
  /** Required now: the api refuses to start without it. */
  required: boolean;
}

export const ENV_VARS = [
  { name: 'APP_ENV', required: true },
  { name: 'APP_URL', required: true },
  { name: 'SESSION_SECRET', required: true },
  { name: 'LANE', required: false },
  { name: 'API_PORT', required: false },
  { name: 'API_MAX_BODY_BYTES', required: false },
  { name: 'IDEMPOTENCY_RETENTION_HOURS', required: false },
  { name: 'CLOUD_REGION', required: false },
  { name: 'DATABASE_URL', required: false },
  { name: 'APP_DATABASE_URL', required: false },
  { name: 'DATABASE_CONNECT_TIMEOUT_MS', required: false },
  { name: 'DATABASE_QUERY_TIMEOUT_MS', required: false },
  { name: 'STORAGE_BUCKET', required: false },
  { name: 'STORAGE_ACCESS_KEY_ID', required: false },
  { name: 'STORAGE_SECRET_ACCESS_KEY', required: false },
  { name: 'STORAGE_ENDPOINT', required: false },
  { name: 'STORAGE_REGION', required: false },
  { name: 'FILE_MAX_BYTES', required: false },
  { name: 'FILE_LINK_TTL_SECONDS', required: false },
  { name: 'FILE_RETENTION_PO_DAYS', required: false },
  { name: 'FILE_RETENTION_STANDARD_DAYS', required: false },
  { name: 'WHATSAPP_PHONE_NUMBER_ID', required: false },
  { name: 'WHATSAPP_ACCESS_TOKEN', required: false },
  { name: 'WHATSAPP_DELIVERY_MODE', required: false },
  { name: 'WHATSAPP_BUSINESS_ACCOUNT_ID', required: false },
  { name: 'WHATSAPP_APP_SECRET', required: false },
  { name: 'WHATSAPP_VERIFY_TOKEN', required: false },
  { name: 'WHATSAPP_SENDERS', required: false },
  { name: 'WHATSAPP_API_BASE_URL', required: false },
  { name: 'WHATSAPP_OPT_OUT_KEYWORDS', required: false },
  { name: 'WHATSAPP_OPT_OUT_WORDS', required: false },
  { name: 'EMAIL_INTAKE_MODE', required: false },
  { name: 'EMAIL_INBOX_ADDRESS', required: false },
  { name: 'EMAIL_INTAKE_SNS_TOPIC_ARN', required: false },
  { name: 'EMAIL_INTAKE_BUCKET', required: false },
  { name: 'EMAIL_INTAKE_REGION', required: false },
  { name: 'GMAIL_INTAKE_MODE', required: false },
  { name: 'GMAIL_INTAKE_ADDRESS', required: false },
  { name: 'GMAIL_INTAKE_CLIENT_ID', required: false },
  { name: 'GMAIL_INTAKE_CLIENT_SECRET', required: false },
  { name: 'GMAIL_INTAKE_REFRESH_TOKEN', required: false },
  { name: 'GMAIL_INTAKE_POLL_MINUTES', required: false },
  { name: 'GMAIL_INTAKE_MAX_MESSAGES', required: false },
  { name: 'GMAIL_INTAKE_KEYWORDS', required: false },
  { name: 'EMAIL_IMAP_HOST', required: false },
  { name: 'EMAIL_IMAP_USER', required: false },
  { name: 'EMAIL_IMAP_PASSWORD', required: false },
  { name: 'GEMINI_API_KEY', required: false },
  { name: 'JOBS_ENABLED', required: false },
  { name: 'JOBS_POLL_INTERVAL_MS', required: false },
  { name: 'ACCOUNT_EMAIL_MODE', required: false },
  { name: 'GMAIL_USER', required: false },
  { name: 'GMAIL_APP_PASSWORD', required: false },
  { name: 'SESSION_IDLE_MINUTES', required: false },
  { name: 'AUTH_RATE_WINDOW_MINUTES', required: false },
  { name: 'AUTH_SIGN_IN_PER_PHONE', required: false },
  { name: 'AUTH_SIGN_IN_PER_DEVICE', required: false },
  { name: 'AUTH_RESET_PER_PHONE', required: false },
  { name: 'AUTH_RESET_PER_DEVICE', required: false },
  { name: 'RELEASE_VERSION', required: false },
  { name: 'ALERT_EMAIL', required: false },
  { name: 'ALERT_GROUP_MINUTES', required: false },
  { name: 'LOG_RETENTION_DAYS', required: false },
  { name: 'API_RATE_WINDOW_SECONDS', required: false },
  { name: 'API_RATE_PER_USER', required: false },
  { name: 'API_RATE_PER_ADDRESS', required: false },
  { name: 'EDIT_TOKEN_MAX_ATTEMPTS', required: false },
  { name: 'EDIT_TOKEN_PER_PROPOSAL', required: false },
  { name: 'EDIT_TOKEN_PER_OWNER', required: false },
  { name: 'EDIT_TOKEN_WINDOW_MINUTES', required: false },
  { name: 'ACCESS_REVIEW_INTERVAL_DAYS', required: false },
] as const satisfies readonly EnvVarSpec[];

export type EnvVarName = (typeof ENV_VARS)[number]['name'];

/** The opt-out replies until the word list is decided (EP-39-S5, FU-101). */
export const DEFAULT_WHATSAPP_OPT_OUT_WORDS = ['STOP'] as const;

/** The owner reviews who can sign in every 90 days (EP-39-S12). */
export const DEFAULT_ACCESS_REVIEW_INTERVAL_DAYS = 90;
/** Largest request body the api parses (EP-03-S2): 100 kB. */
export const DEFAULT_MAX_BODY_BYTES = 102400;
/** How long a create's idempotency key is kept (EP-03-S8): 24 hours. */
export const DEFAULT_IDEMPOTENCY_RETENTION_HOURS = 24;
/** Give up opening a database connection or waiting for a free pool slot after 5 s. */
export const DEFAULT_DATABASE_CONNECT_TIMEOUT_MS = 5000;
/** Cancel a database statement after 30 s. */
export const DEFAULT_DATABASE_QUERY_TIMEOUT_MS = 30000;
/** A session ends after 720 minutes (12 h) without an accepted operation (EP-04-S11). */
export const DEFAULT_SESSION_IDLE_MINUTES = 720;
/** Sign-in and reset request limits per window (EP-04-S9). */
export const DEFAULT_AUTH_LIMITS: AuthLimitsConfig = {
  windowMinutes: 15,
  signInPerPhone: 10,
  signInPerDevice: 30,
  resetPerPhone: 3,
  resetPerDevice: 10,
};
/**
 * The general API limit per window (EP-39-S3, user-approved; provisional, tune in staging):
 * 300 requests per signed-in user and 1200 per client address per 60 s.
 */
export const DEFAULT_API_RATE_LIMITS: ApiRateLimitsConfig = { windowSeconds: 60, perUser: 300, perAddress: 1200 };
/**
 * Edit-token limits (EP-25-S9, user decision; EP-39 tunes them in staging, FU-EP25-02): 3 wrong
 * tries burn a token, and 3 tokens per proposal and 10 per owner may be sent in 15 minutes.
 */
export const DEFAULT_EDIT_TOKEN_LIMITS: EditTokenLimitsConfig = { maxAttempts: 3, perProposal: 3, perOwner: 10, windowMinutes: 15 };
/** Object storage region when STORAGE_REGION is unset (S3-compatible stores accept any name). */
export const DEFAULT_STORAGE_REGION = 'us-east-1';
/** Largest uploaded file (EP-09, open item): 10 MB. */
export const DEFAULT_FILE_MAX_BYTES = 10485760;
/** Lifetime of a signed file link (EP-09-S5): 900 s (15 min). */
export const DEFAULT_FILE_LINK_TTL_SECONDS = 900;
/** Days a purchase-order file (retention class `po`) is kept (EP-09-S12): 365. */
export const DEFAULT_FILE_RETENTION_PO_DAYS = 365;
/** The release named in error reports when RELEASE_VERSION is unset (EP-37-S3). */
export const DEFAULT_RELEASE_VERSION = 'dev';
/** Repeats of an alert of the same kind and error inside this many minutes are grouped (EP-37, answered). */
export const DEFAULT_ALERT_GROUP_MINUTES = 60;
/** Days operational data (client timings, request metrics, closed alerts, uptime results) is kept (EP-37-S11, answered). */
export const DEFAULT_LOG_RETENTION_DAYS = 30;
const MIN_SESSION_SECRET_LENGTH = 32;
/** The scheduler looks for due jobs every 15 s, so a due job starts within a minute (EP-10-S1). */
export const DEFAULT_JOBS_POLL_INTERVAL_MS = 15000;
const JOBS_POLL_INTERVAL_RANGE_MS = [1000, 60000] as const;
/**
 * How account emails and notice emails are sent: the dev stub, Gmail (EP-11-S12, answered D4a),
 * or not at all (EP-04-S4).
 */
export type AccountEmailMode = 'stub' | 'gmail' | 'disabled';
/**
 * How WhatsApp messages go out (EP-12-S1): the EP-11 dev stub, the Meta WhatsApp Cloud API (D8),
 * or not at all. Unset is stub outside production and disabled in production; stub is refused in
 * production.
 */
export type WhatsAppMode = 'stub' | 'whatsapp' | 'disabled';
/** Meta Graph API base when WHATSAPP_API_BASE_URL is unset. */
export const DEFAULT_WHATSAPP_API_BASE_URL = 'https://graph.facebook.com/v21.0';
/** Opt-out keywords when WHATSAPP_OPT_OUT_KEYWORDS is unset (EP-12-S10: STOP until decided). */
export const DEFAULT_WHATSAPP_OPT_OUT_KEYWORDS = ['STOP'] as const;
/** One sender number from WHATSAPP_SENDERS (EP-12-S1 AC5). */
export interface WhatsAppSenderConfig {
  displayName: string;
  phoneE164: string;
  /** Meta phone number id. */
  providerAccountRef: string;
}
/** The Meta Cloud API settings; set only when whatsappMode is whatsapp. Never logged. */
export interface WhatsAppConfig {
  businessAccountId: string;
  /** The default sender's phone number id (WHATSAPP_PHONE_NUMBER_ID). */
  phoneNumberId: string;
  accessToken: string;
  appSecret: string;
  verifyToken: string;
  apiBaseUrl: string;
  senders: WhatsAppSenderConfig[];
  optOutKeywords: string[];
}
const WHATSAPP_REQUIRED = [
  'WHATSAPP_BUSINESS_ACCOUNT_ID',
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_APP_SECRET',
  'WHATSAPP_VERIFY_TOKEN',
  'WHATSAPP_SENDERS',
] as const satisfies readonly EnvVarName[];
/**
 * How purchase-order emails arrive (EP-29-S2): `ses` is Amazon SES storing the raw email in S3 and
 * posting a signed SNS notification to POST /api/email/inbound; `off` (unset) mounts no route.
 */
export type EmailIntakeMode = 'ses' | 'off';
/** The SES and S3 region when EMAIL_INTAKE_REGION is unset (Mumbai). */
export const DEFAULT_EMAIL_INTAKE_REGION = 'ap-south-1';
/** The SES intake settings; set only when emailIntakeMode is ses. */
export interface EmailIntakeConfig {
  /** The shop inbox; a notification for any other recipient is refused. */
  inboxAddress: string;
  /** The only SNS topic whose notifications are accepted. */
  snsTopicArn: string;
  /** The S3 bucket the SES receipt rule writes the raw emails to. */
  bucket: string;
  region: string;
}
const EMAIL_INTAKE_REQUIRED = [
  'EMAIL_INBOX_ADDRESS',
  'EMAIL_INTAKE_SNS_TOPIC_ARN',
  'EMAIL_INTAKE_BUCKET',
] as const satisfies readonly EnvVarName[];
/**
 * How lead emails arrive from Gmail (Gmail lead automation): `gmail` is a poller on the job
 * scheduler that reads one mailbox through the Gmail API (read-only); `off` (unset) registers no job.
 */
export type GmailIntakeMode = 'gmail' | 'off';
/** Minutes between two Gmail polls when GMAIL_INTAKE_POLL_MINUTES is unset. */
export const DEFAULT_GMAIL_POLL_MINUTES = 15;
/** Messages read for each page when GMAIL_INTAKE_MAX_MESSAGES is unset. */
export const DEFAULT_GMAIL_MAX_MESSAGES = 50;
const GMAIL_POLL_MINUTES_RANGE = [1, 1440] as const;
const GMAIL_MAX_MESSAGES_RANGE = [1, 200] as const;
/** The Gmail lead intake settings; set only when gmailIntakeMode is gmail. Never logged. */
export interface GmailIntakeConfig {
  /** The mailbox the credentials belong to (lower case); a token for another account is refused. */
  address: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  pollMinutes: number;
  maxMessages: number;
  /** The order-inquiry words; undefined = the built-in list. */
  keywords?: string[];
}
const GMAIL_INTAKE_REQUIRED = [
  'GMAIL_INTAKE_ADDRESS',
  'GMAIL_INTAKE_CLIENT_ID',
  'GMAIL_INTAKE_CLIENT_SECRET',
  'GMAIL_INTAKE_REFRESH_TOKEN',
] as const satisfies readonly EnvVarName[];
/** `Name|+919800000000|<phone number id>` entries separated by `;`, or null when malformed. */
export function parseWhatsAppSenders(text: string): WhatsAppSenderConfig[] | null {
  const entries = text
    .split(';')
    .map((e) => e.trim())
    .filter((e) => e !== '');
  if (entries.length === 0) return null;
  const senders: WhatsAppSenderConfig[] = [];
  for (const entry of entries) {
    const parts = entry.split('|').map((p) => p.trim());
    if (parts.length !== 3) return null;
    const [displayName, phoneE164, providerAccountRef] = parts;
    if (displayName === '' || providerAccountRef === '' || !/^\+\d{10,15}$/.test(phoneE164)) return null;
    senders.push({ displayName, phoneE164, providerAccountRef });
  }
  return senders;
}
export interface AuthLimitsConfig {
  windowMinutes: number;
  signInPerPhone: number;
  signInPerDevice: number;
  resetPerPhone: number;
  resetPerDevice: number;
}

export interface ApiRateLimitsConfig {
  windowSeconds: number;
  perUser: number;
  perAddress: number;
}
export interface EditTokenLimitsConfig {
  /** Wrong tries after which a token is burnt (A). */
  maxAttempts: number;
  /** Tokens one proposal may have sent per window (R). */
  perProposal: number;
  /** Tokens one owner may have sent per window, across proposals (O). */
  perOwner: number;
  windowMinutes: number;
}
export interface Config {
  appEnv: AppEnv;
  appUrl: string;
  sessionSecret: string;
  /** Development lane (LANE), or undefined for the default single-developer setup. */
  lane?: string;
  port: number;
  /** Request bodies larger than this are refused before parsing. */
  maxBodyBytes: number;
  /** Hours an idempotency key and its result id are kept before cleanup removes them. */
  idempotencyRetentionHours: number;
  /** Hosting region (D10: an India region; the exact name follows the D1a provider). */
  cloudRegion?: string;
  /** Optional until the epic that uses them (database EP-02, storage, WhatsApp, email, LLM). */
  databaseUrl?: string;
  /**
   * The api's own connection as role goldsmith_app (FU-001, EP-06-S1), lane applied. Migrations,
   * seed and reset keep databaseUrl. Unset: the api uses databaseUrl (refused outside development).
   */
  appDatabaseUrl?: string;
  /** Connect / slot-wait timeout of the api's database pool, ms. */
  databaseConnectTimeoutMs: number;
  /** Statement and query timeout of the api's database pool, ms. */
  databaseQueryTimeoutMs: number;
  storageBucket?: string;
  storageAccessKeyId?: string;
  storageSecretAccessKey?: string;
  /** S3-compatible endpoint (local SeaweedFS: http://localhost:8333); unset = the provider's default. */
  storageEndpoint?: string;
  storageRegion: string;
  /** Uploads larger than this many bytes are refused (EP-09). */
  fileMaxBytes: number;
  /** Seconds a signed file link stays valid. */
  fileLinkTtlSeconds: number;
  /** Days a purchase-order file is kept before the retention run removes it. */
  fileRetentionPoDays: number;
  /** Days a standard file (photos, references, bench) is kept; undefined = kept forever. */
  fileRetentionStandardDays?: number;
  whatsappPhoneNumberId?: string;
  whatsappAccessToken?: string;
  /** The whole-message replies that withdraw WhatsApp consent (EP-39-S5), compared ignoring case. */
  whatsappOptOutWords: string[];
  /** ses accepts SES email notifications; off mounts no email route (EP-29-S2). */
  emailIntakeMode: EmailIntakeMode;
  /** Set only when emailIntakeMode is ses. */
  emailIntake?: EmailIntakeConfig;
  /** gmail polls one Gmail mailbox for lead emails; off registers no job. */
  gmailIntakeMode: GmailIntakeMode;
  /** Set only when gmailIntakeMode is gmail. */
  gmailIntake?: GmailIntakeConfig;
  emailImapHost?: string;
  emailImapUser?: string;
  emailImapPassword?: string;
  geminiApiKey?: string;
  /** Run the background job scheduler in this process (EP-10). */
  jobsEnabled: boolean;
  /** How often the scheduler looks for due jobs, ms. */
  jobsPollIntervalMs: number;
  /** `stub` keeps account emails in memory for the dev mailbox; `disabled` refuses to send. */
  accountEmailMode: AccountEmailMode;
  /** The Gmail account and app password; set only when accountEmailMode is gmail. Never logged. */
  gmail?: { user: string; appPassword: string };
  /** stub keeps EP-11's dev stub, whatsapp sends through Meta, disabled refuses (EP-12-S1). */
  whatsappMode: WhatsAppMode;
  /** Set only when whatsappMode is whatsapp. */
  whatsapp?: WhatsAppConfig;
  /** Whole-message keywords that switch a customer's consent off (EP-12-S10). */
  whatsappOptOutKeywords: string[];
  /** Minutes without an accepted operation after which a session ends. */
  sessionIdleMinutes: number;
  /** Fixed-window limits on sign-in and reset requests per phone and per device. */
  authLimits: AuthLimitsConfig;
  /** The deployed release, carried by every error report (EP-37-S3); set by the deploy. */
  releaseVersion: string;
  /** Where every operational alert is emailed (EP-37); unset = alerts are stored and logged only. Never logged. */
  alertEmail?: string;
  /** Minutes inside which repeats of an alert are grouped into one. */
  alertGroupMinutes: number;
  /** Days operational data is kept before the ops-retention job deletes it. */
  logRetentionDays: number;
  /** Fixed-window general limit on every request per signed-in user and per client address. */
  apiRateLimits: ApiRateLimitsConfig;
  /** Wrong tries per edit token and tokens sent per proposal and per owner in a fixed window (EP-25-S9). */
  editTokenLimits: EditTokenLimitsConfig;
  /** Days from one access review to the next, and from the reminder job's first run to the first (EP-39-S12). */
  accessReviewIntervalDays: number;
}

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid api configuration:\n  - ${problems.join('\n  - ')}\nSee .env.example for every variable.`);
    this.name = 'ConfigError';
  }
}

type Env = Record<string, string | undefined>;

/** Read and validate the configuration. Throws a ConfigError naming every bad or missing variable. */
export function loadConfig(env: Env = process.env): Config {
  const problems: string[] = [];
  const read = (name: EnvVarName): string | undefined => {
    const v = env[name]?.trim();
    return v ? v : undefined;
  };

  for (const spec of ENV_VARS) {
    if (spec.required && read(spec.name) === undefined) {
      problems.push(`${spec.name} is required but missing or empty`);
    }
  }

  const appEnv = read('APP_ENV');
  if (appEnv !== undefined && !(APP_ENVS as readonly string[]).includes(appEnv)) {
    problems.push(`APP_ENV must be one of ${APP_ENVS.join(', ')}`);
  }

  const appUrl = read('APP_URL');
  if (appUrl !== undefined && !URL.canParse(appUrl)) {
    problems.push('APP_URL must be an absolute URL, e.g. http://localhost:3000');
  }

  const sessionSecret = read('SESSION_SECRET');
  if (sessionSecret !== undefined && sessionSecret.length < MIN_SESSION_SECRET_LENGTH) {
    problems.push(`SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters`);
  }

  let lane: string | undefined;
  try {
    lane = readLane(env);
  } catch (e) {
    problems.push((e as Error).message);
  }
  const portText = read('API_PORT');
  const port = portText === undefined ? laneApiPort(lane) : Number(portText);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    problems.push('API_PORT must be an integer between 0 and 65535');
  }

  const maxBodyText = read('API_MAX_BODY_BYTES');
  const maxBodyBytes = maxBodyText === undefined ? DEFAULT_MAX_BODY_BYTES : Number(maxBodyText);
  if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes < 1) {
    problems.push('API_MAX_BODY_BYTES must be a positive integer (bytes)');
  }

  const retentionText = read('IDEMPOTENCY_RETENTION_HOURS');
  const idempotencyRetentionHours =
    retentionText === undefined ? DEFAULT_IDEMPOTENCY_RETENTION_HOURS : Number(retentionText);
  if (!Number.isSafeInteger(idempotencyRetentionHours) || idempotencyRetentionHours < 1) {
    problems.push('IDEMPOTENCY_RETENTION_HOURS must be a positive integer (hours)');
  }
  const positiveMs = (name: EnvVarName, fallback: number): number => {
    const text = read(name);
    const ms = text === undefined ? fallback : Number(text);
    if (!Number.isSafeInteger(ms) || ms < 1) problems.push(`${name} must be a positive integer (milliseconds)`);
    return ms;
  };
  const databaseConnectTimeoutMs = positiveMs('DATABASE_CONNECT_TIMEOUT_MS', DEFAULT_DATABASE_CONNECT_TIMEOUT_MS);
  const databaseQueryTimeoutMs = positiveMs('DATABASE_QUERY_TIMEOUT_MS', DEFAULT_DATABASE_QUERY_TIMEOUT_MS);
  const databaseUrl = read('DATABASE_URL');
  const appDatabaseUrl = read('APP_DATABASE_URL');
  const jobsEnabledText = read('JOBS_ENABLED');
  if (jobsEnabledText !== undefined && jobsEnabledText !== 'true' && jobsEnabledText !== 'false') {
    problems.push('JOBS_ENABLED must be true or false');
  }
  const pollText = read('JOBS_POLL_INTERVAL_MS');
  const jobsPollIntervalMs = pollText === undefined ? DEFAULT_JOBS_POLL_INTERVAL_MS : Number(pollText);
  const [minPoll, maxPoll] = JOBS_POLL_INTERVAL_RANGE_MS;
  if (!Number.isSafeInteger(jobsPollIntervalMs) || jobsPollIntervalMs < minPoll || jobsPollIntervalMs > maxPoll) {
    problems.push(`JOBS_POLL_INTERVAL_MS must be an integer between ${minPoll} and ${maxPoll} (milliseconds)`);
  }
  const positive = (name: EnvVarName, fallback: number, unit: string): number => {
    const text = read(name);
    const n = text === undefined ? fallback : Number(text);
    if (!Number.isSafeInteger(n) || n < 1) problems.push(`${name} must be a positive integer (${unit})`);
    return n;
  };
  const sessionIdleMinutes = positive('SESSION_IDLE_MINUTES', DEFAULT_SESSION_IDLE_MINUTES, 'minutes');
  const authLimits: AuthLimitsConfig = {
    windowMinutes: positive('AUTH_RATE_WINDOW_MINUTES', DEFAULT_AUTH_LIMITS.windowMinutes, 'minutes'),
    signInPerPhone: positive('AUTH_SIGN_IN_PER_PHONE', DEFAULT_AUTH_LIMITS.signInPerPhone, 'requests'),
    signInPerDevice: positive('AUTH_SIGN_IN_PER_DEVICE', DEFAULT_AUTH_LIMITS.signInPerDevice, 'requests'),
    resetPerPhone: positive('AUTH_RESET_PER_PHONE', DEFAULT_AUTH_LIMITS.resetPerPhone, 'requests'),
    resetPerDevice: positive('AUTH_RESET_PER_DEVICE', DEFAULT_AUTH_LIMITS.resetPerDevice, 'requests'),
  };
  const apiRateLimits: ApiRateLimitsConfig = {
    windowSeconds: positive('API_RATE_WINDOW_SECONDS', DEFAULT_API_RATE_LIMITS.windowSeconds, 'seconds'),
    perUser: positive('API_RATE_PER_USER', DEFAULT_API_RATE_LIMITS.perUser, 'requests'),
    perAddress: positive('API_RATE_PER_ADDRESS', DEFAULT_API_RATE_LIMITS.perAddress, 'requests'),
  };
  const editTokenLimits: EditTokenLimitsConfig = {
    maxAttempts: positive('EDIT_TOKEN_MAX_ATTEMPTS', DEFAULT_EDIT_TOKEN_LIMITS.maxAttempts, 'attempts'),
    perProposal: positive('EDIT_TOKEN_PER_PROPOSAL', DEFAULT_EDIT_TOKEN_LIMITS.perProposal, 'tokens'),
    perOwner: positive('EDIT_TOKEN_PER_OWNER', DEFAULT_EDIT_TOKEN_LIMITS.perOwner, 'tokens'),
    windowMinutes: positive('EDIT_TOKEN_WINDOW_MINUTES', DEFAULT_EDIT_TOKEN_LIMITS.windowMinutes, 'minutes'),
  };
  const accessReviewIntervalDays = positive('ACCESS_REVIEW_INTERVAL_DAYS', DEFAULT_ACCESS_REVIEW_INTERVAL_DAYS, 'days');
  const optOutText = read('WHATSAPP_OPT_OUT_WORDS');
  const whatsappOptOutWords =
    optOutText === undefined
      ? [...DEFAULT_WHATSAPP_OPT_OUT_WORDS]
      : optOutText
          .split(',')
          .map((word) => word.trim())
          .filter((word) => word !== '');
  if (whatsappOptOutWords.length === 0) problems.push('WHATSAPP_OPT_OUT_WORDS must list at least one word');
  const storageEndpoint = read('STORAGE_ENDPOINT');
  if (storageEndpoint !== undefined && !URL.canParse(storageEndpoint)) {
    problems.push('STORAGE_ENDPOINT must be an absolute URL, e.g. http://localhost:8333');
  }
  const fileMaxBytes = positive('FILE_MAX_BYTES', DEFAULT_FILE_MAX_BYTES, 'bytes');
  const fileLinkTtlSeconds = positive('FILE_LINK_TTL_SECONDS', DEFAULT_FILE_LINK_TTL_SECONDS, 'seconds');
  const fileRetentionPoDays = positive('FILE_RETENTION_PO_DAYS', DEFAULT_FILE_RETENTION_PO_DAYS, 'days');
  const fileRetentionStandardDays =
    read('FILE_RETENTION_STANDARD_DAYS') === undefined
      ? undefined
      : positive('FILE_RETENTION_STANDARD_DAYS', 0, 'days');
  const emailModeText = read('ACCOUNT_EMAIL_MODE');
  if (emailModeText !== undefined && emailModeText !== 'stub' && emailModeText !== 'gmail') {
    problems.push('ACCOUNT_EMAIL_MODE must be stub, gmail or unset');
  }
  if (emailModeText === 'stub' && appEnv === 'production') {
    problems.push('ACCOUNT_EMAIL_MODE=stub is not allowed in production');
  }
  const gmailUser = read('GMAIL_USER');
  const gmailAppPassword = read('GMAIL_APP_PASSWORD');
  if (emailModeText === 'gmail') {
    // The problems name the variable, never its value.
    if (gmailUser === undefined) problems.push('GMAIL_USER is required when ACCOUNT_EMAIL_MODE=gmail');
    if (gmailAppPassword === undefined) problems.push('GMAIL_APP_PASSWORD is required when ACCOUNT_EMAIL_MODE=gmail');
  }
  const alertEmail = read('ALERT_EMAIL');
  if (alertEmail !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(alertEmail)) {
    problems.push('ALERT_EMAIL must be an email address');
  }
  const alertGroupMinutes = positive('ALERT_GROUP_MINUTES', DEFAULT_ALERT_GROUP_MINUTES, 'minutes');
  const logRetentionDays = positive('LOG_RETENTION_DAYS', DEFAULT_LOG_RETENTION_DAYS, 'days');
  const accountEmailMode: AccountEmailMode =
    emailModeText === 'gmail' ? 'gmail' : emailModeText === undefined && appEnv === 'production' ? 'disabled' : 'stub';
  const whatsappModeText = read('WHATSAPP_DELIVERY_MODE');
  if (whatsappModeText !== undefined && whatsappModeText !== 'stub' && whatsappModeText !== 'whatsapp') {
    problems.push('WHATSAPP_DELIVERY_MODE must be stub, whatsapp or unset');
  }
  if (whatsappModeText === 'stub' && appEnv === 'production') {
    problems.push('WHATSAPP_DELIVERY_MODE=stub is not allowed in production');
  }
  const whatsappMode: WhatsAppMode =
    whatsappModeText === 'whatsapp' ? 'whatsapp' : whatsappModeText === undefined && appEnv === 'production' ? 'disabled' : 'stub';
  const whatsappApiBaseUrl = read('WHATSAPP_API_BASE_URL') ?? DEFAULT_WHATSAPP_API_BASE_URL;
  if (!URL.canParse(whatsappApiBaseUrl)) problems.push('WHATSAPP_API_BASE_URL must be an absolute URL');
  const parsedKeywords = (read('WHATSAPP_OPT_OUT_KEYWORDS') ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k !== '');
  const whatsappOptOutKeywords = parsedKeywords.length > 0 ? parsedKeywords : [...DEFAULT_WHATSAPP_OPT_OUT_KEYWORDS];
  let whatsapp: WhatsAppConfig | undefined;
  if (whatsappMode === 'whatsapp') {
    // The problems name the variable, never its value.
    for (const name of WHATSAPP_REQUIRED) {
      if (read(name) === undefined) problems.push(`${name} is required when WHATSAPP_DELIVERY_MODE=whatsapp`);
    }
    const sendersText = read('WHATSAPP_SENDERS');
    const senders = sendersText === undefined ? null : parseWhatsAppSenders(sendersText);
    if (sendersText !== undefined && senders === null) {
      problems.push('WHATSAPP_SENDERS must list entries as Name|+phone|phone number id separated by ;');
    }
    const phoneNumberId = read('WHATSAPP_PHONE_NUMBER_ID');
    if (senders && phoneNumberId !== undefined && !senders.some((s) => s.providerAccountRef === phoneNumberId)) {
      problems.push('WHATSAPP_PHONE_NUMBER_ID must be the phone number id of one entry in WHATSAPP_SENDERS');
    }
    if (senders) {
      whatsapp = {
        businessAccountId: read('WHATSAPP_BUSINESS_ACCOUNT_ID') as string,
        phoneNumberId: phoneNumberId as string,
        accessToken: read('WHATSAPP_ACCESS_TOKEN') as string,
        appSecret: read('WHATSAPP_APP_SECRET') as string,
        verifyToken: read('WHATSAPP_VERIFY_TOKEN') as string,
        apiBaseUrl: whatsappApiBaseUrl.replace(/\/+$/, ''),
        senders,
        optOutKeywords: whatsappOptOutKeywords,
      };
    }
  }
  const emailIntakeModeText = read('EMAIL_INTAKE_MODE');
  if (emailIntakeModeText !== undefined && emailIntakeModeText !== 'ses') {
    problems.push('EMAIL_INTAKE_MODE must be ses or unset');
  }
  const emailIntakeMode: EmailIntakeMode = emailIntakeModeText === 'ses' ? 'ses' : 'off';
  let emailIntake: EmailIntakeConfig | undefined;
  if (emailIntakeMode === 'ses') {
    // The problems name the variable, never its value.
    const missing = EMAIL_INTAKE_REQUIRED.filter((name) => read(name) === undefined);
    for (const name of missing) problems.push(`${name} is required when EMAIL_INTAKE_MODE=ses`);
    if (missing.length === 0) {
      emailIntake = {
        inboxAddress: read('EMAIL_INBOX_ADDRESS') as string,
        snsTopicArn: read('EMAIL_INTAKE_SNS_TOPIC_ARN') as string,
        bucket: read('EMAIL_INTAKE_BUCKET') as string,
        region: read('EMAIL_INTAKE_REGION') ?? DEFAULT_EMAIL_INTAKE_REGION,
      };
    }
  }
  const gmailIntakeModeText = read('GMAIL_INTAKE_MODE');
  if (gmailIntakeModeText !== undefined && gmailIntakeModeText !== 'gmail') {
    problems.push('GMAIL_INTAKE_MODE must be gmail or unset');
  }
  const gmailIntakeMode: GmailIntakeMode = gmailIntakeModeText === 'gmail' ? 'gmail' : 'off';
  let gmailIntake: GmailIntakeConfig | undefined;
  if (gmailIntakeMode === 'gmail') {
    // The problems name the variable, never its value.
    const missing = GMAIL_INTAKE_REQUIRED.filter((name) => read(name) === undefined);
    for (const name of missing) problems.push(`${name} is required when GMAIL_INTAKE_MODE=gmail`);
    const address = read('GMAIL_INTAKE_ADDRESS');
    if (address !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      problems.push('GMAIL_INTAKE_ADDRESS must be an email address');
    }
    const inRange = (name: EnvVarName, fallback: number, [min, max]: readonly [number, number], unit: string): number => {
      const text = read(name);
      const n = text === undefined ? fallback : Number(text);
      if (!Number.isSafeInteger(n) || n < min || n > max) problems.push(`${name} must be an integer between ${min} and ${max} (${unit})`);
      return n;
    };
    const pollMinutes = inRange('GMAIL_INTAKE_POLL_MINUTES', DEFAULT_GMAIL_POLL_MINUTES, GMAIL_POLL_MINUTES_RANGE, 'minutes');
    const maxMessages = inRange('GMAIL_INTAKE_MAX_MESSAGES', DEFAULT_GMAIL_MAX_MESSAGES, GMAIL_MAX_MESSAGES_RANGE, 'messages');
    const keywordsText = read('GMAIL_INTAKE_KEYWORDS');
    const keywords =
      keywordsText === undefined
        ? undefined
        : keywordsText
            .split(',')
            .map((k) => k.trim())
            .filter((k) => k !== '');
    if (keywords !== undefined && keywords.length === 0) problems.push('GMAIL_INTAKE_KEYWORDS must list at least one keyword');
    if (missing.length === 0 && address !== undefined) {
      gmailIntake = {
        address: address.toLowerCase(),
        clientId: read('GMAIL_INTAKE_CLIENT_ID') as string,
        clientSecret: read('GMAIL_INTAKE_CLIENT_SECRET') as string,
        refreshToken: read('GMAIL_INTAKE_REFRESH_TOKEN') as string,
        pollMinutes,
        maxMessages,
        ...(keywords ? { keywords } : {}),
      };
    }
  }
  if (problems.length > 0) throw new ConfigError(problems);

  return {
    appEnv: appEnv as AppEnv,
    appUrl: appUrl as string,
    sessionSecret: sessionSecret as string,
    lane,
    port,
    maxBodyBytes,
    idempotencyRetentionHours,
    cloudRegion: read('CLOUD_REGION'),
    databaseUrl: databaseUrl === undefined ? undefined : laneDatabaseUrl(databaseUrl, lane),
    appDatabaseUrl: appDatabaseUrl === undefined ? undefined : laneDatabaseUrl(appDatabaseUrl, lane),
    databaseConnectTimeoutMs,
    databaseQueryTimeoutMs,
    storageBucket: read('STORAGE_BUCKET'),
    storageAccessKeyId: read('STORAGE_ACCESS_KEY_ID'),
    storageSecretAccessKey: read('STORAGE_SECRET_ACCESS_KEY'),
    storageEndpoint,
    storageRegion: read('STORAGE_REGION') ?? DEFAULT_STORAGE_REGION,
    fileMaxBytes,
    fileLinkTtlSeconds,
    fileRetentionPoDays,
    fileRetentionStandardDays,
    whatsappPhoneNumberId: read('WHATSAPP_PHONE_NUMBER_ID'),
    whatsappAccessToken: read('WHATSAPP_ACCESS_TOKEN'),
    whatsappOptOutWords,
    emailIntakeMode,
    ...(emailIntake ? { emailIntake } : {}),
    gmailIntakeMode,
    ...(gmailIntake ? { gmailIntake } : {}),
    emailImapHost: read('EMAIL_IMAP_HOST'),
    emailImapUser: read('EMAIL_IMAP_USER'),
    emailImapPassword: read('EMAIL_IMAP_PASSWORD'),
    geminiApiKey: read('GEMINI_API_KEY'),
    jobsEnabled: jobsEnabledText !== 'false',
    jobsPollIntervalMs,
    accountEmailMode,
    ...(accountEmailMode === 'gmail' ? { gmail: { user: gmailUser as string, appPassword: gmailAppPassword as string } } : {}),
    whatsappMode,
    ...(whatsapp ? { whatsapp } : {}),
    whatsappOptOutKeywords,
    sessionIdleMinutes,
    authLimits,
    releaseVersion: read('RELEASE_VERSION') ?? DEFAULT_RELEASE_VERSION,
    alertEmail,
    alertGroupMinutes,
    logRetentionDays,
    apiRateLimits,
    editTokenLimits,
    accessReviewIntervalDays,
  };
}
