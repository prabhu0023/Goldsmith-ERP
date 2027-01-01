/**
 * Record of a secret rotation (EP-39-S13 AC4). `recordSecretRotation` checks the entry (a secret
 * name from the rotation procedure, docs/setup/secrets-rotation.md, the day and who rotated it)
 * and appends one markdown table row to `docs/setup/secret-rotations.md`. The record never holds
 * the secret value: there is no field for it, and the CLI refuses a `--value` argument. A missing
 * file is created with its header. The path is injectable so tests write to a temporary file.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The secrets of docs/setup/secrets-rotation.md, by their environment variable names. */
export const ROTATED_SECRETS = [
  'WHATSAPP_ACCESS_TOKEN',
  'GMAIL_APP_PASSWORD',
  'GMAIL_INTAKE_CLIENT_SECRET',
  'GMAIL_INTAKE_REFRESH_TOKEN',
  'EMAIL_IMAP_PASSWORD',
  'GEMINI_API_KEY',
  'STORAGE_ACCESS_KEY_ID',
  'STORAGE_SECRET_ACCESS_KEY',
  'DATABASE_URL',
  'APP_DATABASE_URL',
  'SESSION_SECRET',
  'BACKUP_ENCRYPTION_KEY',
] as const;
export type RotatedSecret = (typeof ROTATED_SECRETS)[number];

/** Works from src/ops (tsx) and dist/ops (built): the repository root is four folders up. */
export const DEFAULT_ROTATIONS_PATH = fileURLToPath(new URL('../../../../docs/setup/secret-rotations.md', import.meta.url));
export const ROTATIONS_HEADER = [
  '# Secret rotations',
  '',
  'One row per secret rotation, added by `npm run secret:record` after following [secrets-rotation.md](secrets-rotation.md). A row names the secret, the day it was rotated and who did it. It never holds the old or the new value. Do not edit rows by hand.',
  '',
  '| Date | Secret | Environment | Rotated by |',
  '| --- | --- | --- | --- |',
  '',
].join('\n');

export interface SecretRotationEntry {
  secret: string;
  /** Calendar day, `YYYY-MM-DD`. */
  date: string;
  environment: string;
  rotatedBy: string;
}
export interface SecretRotationRecorded {
  row: string;
  path: string;
}
export class SecretRecordError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecretRecordError';
  }
}

const cell = (text: string): string => text.replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
function requireText(value: string | undefined, label: string): string {
  const text = value?.trim() ?? '';
  if (text === '') throw new SecretRecordError(`${label} is required`);
  return text;
}
export function validateDay(value: string | undefined, label = 'Date'): string {
  const date = requireText(value, label);
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : undefined;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new SecretRecordError(`${label} "${date}" must be a real calendar day written YYYY-MM-DD`);
  }
  return date;
}
export function isRotatedSecret(name: string): name is RotatedSecret {
  return (ROTATED_SECRETS as readonly string[]).includes(name);
}

export function recordSecretRotation(entry: SecretRotationEntry, options: { path?: string } = {}): SecretRotationRecorded {
  const path = options.path ?? DEFAULT_ROTATIONS_PATH;
  const secret = requireText(entry.secret, 'Secret');
  if (!isRotatedSecret(secret)) {
    // The given text is not echoed: it may be a value pasted by mistake.
    throw new SecretRecordError(`That is not a secret of the rotation procedure; use one of ${ROTATED_SECRETS.join(', ')}`);
  }
  const date = validateDay(entry.date);
  const environment = requireText(entry.environment, 'Environment');
  const rotatedBy = requireText(entry.rotatedBy, 'Rotated by');
  const row = `| ${[date, secret, cell(environment), cell(rotatedBy)].join(' | ')} |`;
  let text = existsSync(path) ? readFileSync(path, 'utf8') : '';
  if (text.trim() === '') text = ROTATIONS_HEADER;
  if (!text.endsWith('\n')) text += '\n';
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${text}${row}\n`);
  return { row, path };
}
