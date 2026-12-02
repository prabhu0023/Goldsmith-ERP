/**
 * The production service functions, one per contract operation (see README.md in this folder).
 * The app registers exactly these; a name the contract does not declare stops it at startup.
 */
import type { contract } from '@goldsmith/shared';
import { customerHandlers } from '../customers/index.js';
import { listAuditEntries } from '../audit/list-audit-entries.js';
import { readAuditEntry } from '../audit/read-audit-entry.js';
import { createKarigarHandlers } from '../karigars/index.js';
import { liveHandlers } from '../live/live-operations.js';
import { readRailBadges } from '../live/read-rail-badges.js';
import { listMyNotifications } from '../notifications/list-my-notifications.js';
import { markNotificationRead } from '../notifications/mark-notification-read.js';
import { readNotificationDelivery } from '../notifications/read-notification-delivery.js';
import { createClientReportHandlers } from '../observability/client-reports.js';
import { defaultLogger, type Logger } from '../observability/logger.js';
import { DEFAULT_RELEASE_VERSION } from '../config.js';
import type { Handlers } from '../pipeline/registry.js';
import { createAdjustmentEntry } from '../pool/create-adjustment-entry.js';
import { createOpeningEntry } from '../pool/create-opening-entry.js';
import { createReturnEntry } from '../pool/create-return-entry.js';
import { listPoolEntries } from '../pool/list-pool-entries.js';
import { readCustodySummary } from '../pool/read-custody-summary.js';
import { readGoldWithKarigar } from '../pool/read-gold-with-karigar.js';
import { readPoolBalance } from '../pool/read-pool-balance.js';
import { scaleHandlers } from '../scales/index.js';
import { listSettingChanges } from '../settings/list-setting-changes.js';
import { readSettings } from '../settings/read-settings.js';
import { setSetting } from '../settings/set-setting.js';
import { createUserHandlers, type UserHandlerDeps } from '../users/index.js';
import { listJobRuns } from './list-job-runs.js';
import { listMyJobs } from './list-my-jobs.js';
import { markLeadLost } from './mark-lead-lost.js';
import { readMyJob } from './read-my-job.js';
import { readPiece } from './read-piece.js';
import { retryJobRun } from './retry-job-run.js';

export const handlers: Handlers<typeof contract> = {
  markLeadLost,
  listJobRuns,
  retryJobRun,
  listMyJobs,
  readMyJob,
  readPiece,
  readPoolBalance,
  listPoolEntries,
  createOpeningEntry,
  createReturnEntry,
  createAdjustmentEntry,
  readCustodySummary,
  readGoldWithKarigar,
  readSettings,
  setSetting,
  listSettingChanges,
  listAuditEntries,
  readAuditEntry,
  readRailBadges,
  listMyNotifications,
  markNotificationRead,
  readNotificationDelivery,
};

/**
 * Every production handler, including the user operations, which need the account mailer (EP-05),
 * the live channel's operations (EP-07) and the client reports, which need the logger and release
 * (EP-37).
 */
export interface ServiceHandlerDeps extends UserHandlerDeps {
  logger?: Logger;
  release?: string;
}
export function createServiceHandlers(deps: ServiceHandlerDeps): Handlers<typeof contract> {
  const reports = createClientReportHandlers({ logger: deps.logger ?? defaultLogger, release: deps.release ?? DEFAULT_RELEASE_VERSION });
  return { ...handlers, ...createUserHandlers(deps), ...createKarigarHandlers(deps), ...customerHandlers, ...scaleHandlers, ...liveHandlers, ...reports };
}
