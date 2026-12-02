/**
 * Set-up for the EP-29 email intake tests. Nothing here talks to AWS: SNS bodies are signed with a
 * node:crypto key pair made per test run, the certificate fetcher and the subscription
 * confirmation are fakes, raw emails are built as MIME text and read from memoryEmailSource, and
 * attachments go to MemoryStorage.
 */
import { createSign, generateKeyPairSync, type KeyObject, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { emailIntakeJob } from '../../src/email-intake/email-intake-job.js';
import { memoryEmailSource } from '../../src/email-intake/email-source.js';
import { EMAIL_INTAKE_JOB, EMAIL_INTAKE_MAX_ATTEMPTS } from '../../src/email-intake/email-webhook-router.js';
import { MemoryStorage } from '../../src/files/memory-storage.js';
import { scheduleJob } from '../../src/jobs/job-store.js';
import { makeScheduler, manualClock } from '../jobs/job-test-helpers.js';
import { notifyShop } from '../notifications/notify-test-helpers.js';
export const INBOX = 'orders@jgdjewellers.in';
export const BUCKET = 'jgd-email-intake';
export const TOPIC_ARN = 'arn:aws:sns:ap-south-1:123456789012:jgd-email-intake';
export const CERT_URL = 'https://sns.ap-south-1.amazonaws.com/SimpleNotificationService-0000000000000000000000.pem';
export const SUBSCRIBE_URL = `https://sns.ap-south-1.amazonaws.com/?Action=ConfirmSubscription&TopicArn=${TOPIC_ARN}&Token=tok-1`;
export const SETTINGS = { inboxAddress: INBOX, snsTopicArn: TOPIC_ARN, bucket: BUCKET };
const MB = 1024 * 1024;
const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const keys = pair();
/** A key pair SNS did not use: its signatures must be refused. */
export const otherKey: KeyObject = pair().privateKey;
export const PUBLIC_KEY_PEM = keys.publicKey.export({ type: 'spki', format: 'pem' }) as string;
/** A certificate fetcher that answers the test public key and records the URLs it was asked for. */
export function fakeCertFetcher() {
  const urls: string[] = [];
  return {
    urls,
    fetchCert: async (url: string) => {
      urls.push(url);
      return PUBLIC_KEY_PEM;
    },
  };
}
/** A subscription confirmation that records the SubscribeURLs instead of visiting them. */
export function fakeConfirmSubscription() {
  const urls: string[] = [];
  return {
    urls,
    confirm: async (url: string) => {
      urls.push(url);
    },
  };
}
/** AWS's string to sign, written from the SNS documentation (not from the code under test). */
function stringToSign(m: Record<string, string>): string {
  const keysOf =
    m.Type === 'Notification'
      ? ['Message', 'MessageId', 'Subject', 'Timestamp', 'TopicArn', 'Type']
      : ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'];
  return keysOf.filter((k) => m[k] !== undefined).map((k) => `${k}\n${m[k]}\n`).join('');
}
/** `fields` as SNS posts them: SignatureVersion, SigningCertURL and the Signature added. */
export function signSns(
  fields: Record<string, string>,
  opts: { version?: '1' | '2'; key?: KeyObject; certUrl?: string } = {},
): Record<string, string> {
  const version = opts.version ?? '2';
  const signed = { ...fields, SignatureVersion: version, SigningCertURL: opts.certUrl ?? CERT_URL };
  const signature = createSign(version === '1' ? 'RSA-SHA1' : 'RSA-SHA256')
    .update(stringToSign(signed))
    .sign(opts.key ?? keys.privateKey, 'base64');
  return { ...signed, Signature: signature };
}
export interface SesMail {
  sesMessageId?: string;
  recipients?: string[];
  bucket?: string;
  objectKey?: string;
  timestamp?: string;
  /** SES receipt verdict statuses; unset leaves them out. */
  verdicts?: { virus?: string; spam?: string; spf?: string; dkim?: string };
  /** Sender and subject as SES puts them in commonHeaders (checked to stay out of logs). */
  source?: string;
  subject?: string;
}
/** An SES "Received" message with an S3 action, as SES posts it to SNS. */
export function sesReceivedMessage(m: SesMail = {}): Record<string, unknown> {
  const sesMessageId = m.sesMessageId ?? 'ses-0001';
  const source = m.source ?? 'orders@srimurugan.example';
  return {
    notificationType: 'Received',
    mail: {
      timestamp: m.timestamp ?? '2026-12-01T10:00:00.000Z',
      source,
      messageId: sesMessageId,
      destination: m.recipients ?? [INBOX],
      commonHeaders: { from: [`Sri Murugan Jewellers <${source}>`], to: m.recipients ?? [INBOX], subject: m.subject ?? 'PO 4471' },
    },
    receipt: {
      timestamp: m.timestamp ?? '2026-12-01T10:00:00.000Z',
      recipients: m.recipients ?? [INBOX],
      ...(m.verdicts?.virus ? { virusVerdict: { status: m.verdicts.virus } } : {}),
      ...(m.verdicts?.spam ? { spamVerdict: { status: m.verdicts.spam } } : {}),
      ...(m.verdicts?.spf ? { spfVerdict: { status: m.verdicts.spf } } : {}),
      ...(m.verdicts?.dkim ? { dkimVerdict: { status: m.verdicts.dkim } } : {}),
      action: { type: 'S3', topicArn: TOPIC_ARN, bucketName: m.bucket ?? BUCKET, objectKeyPrefix: 'inbound/', objectKey: m.objectKey ?? `inbound/${sesMessageId}` },
    },
  };
}
/** An unsigned SNS Notification carrying `message`. */
export function snsNotification(message: Record<string, unknown>, extra: Record<string, string> = {}): Record<string, string> {
  return {
    Type: 'Notification',
    MessageId: randomUUID(),
    TopicArn: TOPIC_ARN,
    Subject: 'Amazon SES Email Receipt Notification',
    Message: JSON.stringify(message),
    Timestamp: '2026-12-01T10:00:01.000Z',
    ...extra,
  };
}
/** An unsigned SNS SubscriptionConfirmation. */
export function snsSubscription(extra: Record<string, string> = {}): Record<string, string> {
  return {
    Type: 'SubscriptionConfirmation',
    MessageId: randomUUID(),
    Token: 'tok-1',
    TopicArn: TOPIC_ARN,
    Message: `You have chosen to subscribe to the topic ${TOPIC_ARN}.`,
    SubscribeURL: SUBSCRIBE_URL,
    Timestamp: '2026-12-01T09:00:00.000Z',
    ...extra,
  };
}
export interface MimeAttachment {
  filename: string;
  contentType: string;
  bytes: Buffer;
}
export interface MimeEmail {
  from?: string;
  to?: string;
  subject?: string;
  /** Without <>; null leaves the header out. */
  messageId?: string | null;
  references?: string;
  inReplyTo?: string;
  text?: string;
  html?: string;
  attachments?: MimeAttachment[];
}
const wrap = (b64: string): string => b64.replace(/.{1,76}/g, '$&\r\n');
/** A raw RFC 5322 email: multipart/mixed with the text (or HTML) part and base64 attachments. */
export function buildMime(e: MimeEmail = {}): Buffer {
  const boundary = 'b1_jgd_test_boundary';
  const headers = [
    `From: ${e.from ?? 'Sri Murugan Jewellers <orders@srimurugan.example>'}`,
    `To: ${e.to ?? INBOX}`,
    `Subject: ${e.subject ?? 'PO 4471'}`,
    'Date: Tue, 01 Dec 2026 15:30:00 +0530',
    ...(e.messageId === null ? [] : [`Message-ID: <${e.messageId ?? 'po-4471@srimurugan.example'}>`]),
    ...(e.references ? [`References: ${e.references}`] : []),
    ...(e.inReplyTo ? [`In-Reply-To: ${e.inReplyTo}`] : []),
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
  ];
  const parts: string[] = [];
  if (e.html !== undefined) parts.push(`Content-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${e.html}`);
  else parts.push(`Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${e.text ?? ''}`);
  for (const a of e.attachments ?? []) {
    parts.push(
      `Content-Type: ${a.contentType}; name="${a.filename}"\r\nContent-Disposition: attachment; filename="${a.filename}"\r\n` +
        `Content-Transfer-Encoding: base64\r\n\r\n${wrap(a.bytes.toString('base64'))}`,
    );
  }
  const body = `${parts.map((p) => `--${boundary}\r\n${p}\r\n`).join('')}--${boundary}--\r\n`;
  return Buffer.from(`${headers.join('\r\n')}\r\n\r\n${body}`);
}
/**
 * A notify shop with the email-intake job (memory email source, memory storage at `maxBytes`,
 * a manual clock at `at`). `deliver` stores the raw email, schedules the job as the webhook does
 * and runs it once.
 */
export async function startEmailIntake(pool: pg.Pool, name: string, opts: { at?: string; maxBytes?: number; storage?: false } = {}) {
  const shop = await notifyShop(pool, name);
  const source = memoryEmailSource();
  const clock = manualClock(opts.at ?? '2026-12-01T10:00:40.000Z');
  const storage = new MemoryStorage();
  const lines: string[] = [];
  const files = { storage, clock, limits: { maxBytes: opts.maxBytes ?? 10 * MB }, log: (l: string) => lines.push(l) };
  const job = emailIntakeJob({ pool, source, files: opts.storage === false ? undefined : files, log: (l) => lines.push(l) });
  const deliver = async (
    raw: Buffer,
    m: { sesMessageId: string; receivedAt?: string; verdicts?: { virus: string | null; spam: string | null; spf: string | null; dkim: string | null } },
  ) => {
    const key = `inbound/${m.sesMessageId}`;
    source.put(BUCKET, key, raw);
    await scheduleJob(pool, shop.ctx, {
      jobName: EMAIL_INTAKE_JOB,
      runKey: m.sesMessageId,
      dueAt: clock.now(),
      maxAttempts: EMAIL_INTAKE_MAX_ATTEMPTS,
      now: clock.now(),
      payload: {
        bucket: BUCKET,
        key,
        sesMessageId: m.sesMessageId,
        receivedAt: m.receivedAt ?? '2026-12-01T10:00:00.000Z',
        ...(m.verdicts ? { verdicts: m.verdicts } : {}),
      },
    });
    await makeScheduler(pool, clock, shop, [job]).tick();
  };
  return { shop, source, clock, storage, lines, job, deliver };
}
