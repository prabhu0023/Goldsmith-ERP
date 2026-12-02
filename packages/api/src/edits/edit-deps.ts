/**
 * What the token operations need besides the transaction (EP-25-S5 to S9). The handlers read
 * these when they run, so a test may fill them in after the app has started.
 */
import type pg from 'pg';
import { DEFAULT_EDIT_TOKEN_LIMITS, type EditTokenLimitsConfig } from '../config.js';
import { disabledEditTokenSender, type EditTokenSender } from './edit-token-sender.js';

export interface EditHandlerDeps {
  /** The app's pool: a wrong token is counted on it, outside the refused request's transaction. */
  pool?: pg.Pool;
  /** SESSION_SECRET, the key of the token hash. */
  editTokenSecret?: string;
  editTokenLimits?: EditTokenLimitsConfig;
  /** Defaults to disabled: every send fails. */
  editTokenSender?: EditTokenSender;
}

export function tokenSecretOf(deps: EditHandlerDeps): string {
  if (!deps.editTokenSecret) throw new Error('Edit tokens need SESSION_SECRET (editTokenSecret)');
  return deps.editTokenSecret;
}

export function poolOf(deps: EditHandlerDeps): pg.Pool {
  if (!deps.pool) throw new Error('Edit tokens need the database pool to count wrong tokens');
  return deps.pool;
}

export const limitsOf = (deps: EditHandlerDeps): EditTokenLimitsConfig => deps.editTokenLimits ?? DEFAULT_EDIT_TOKEN_LIMITS;
export const senderOf = (deps: EditHandlerDeps): EditTokenSender => deps.editTokenSender ?? disabledEditTokenSender;
