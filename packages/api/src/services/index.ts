/**
 * The production service functions, one per contract operation (see README.md in this folder).
 * The app registers exactly these; a name the contract does not declare stops it at startup.
 */
import type { contract } from '@goldsmith/shared';
import { customerHandlers } from '../customers/index.js';
import { listAuditEntries } from '../audit/list-audit-entries.js';
import { readAuditEntry } from '../audit/read-audit-entry.js';
import { createDesignHandlers } from '../designs/index.js';
import { createEditHandlers, type EditHandlerDeps } from '../edits/index.js';
import { createJobHandlers } from '../karigar-jobs/index.js';
import { createKarigarHandlers } from '../karigars/index.js';
import { karigarPortalHandlers } from '../karigar-portal/index.js';
import { leadHandlers } from '../leads/index.js';
import { liveHandlers } from '../live/live-operations.js';
import { readRailBadges } from '../live/read-rail-badges.js';
import { parcelHandlers } from '../parcels/index.js';
import { listMyNotifications } from '../notifications/list-my-notifications.js';
import { markNotificationRead } from '../notifications/mark-notification-read.js';
import { readNotificationDelivery } from '../notifications/read-notification-delivery.js';
import { createClientReportHandlers } from '../observability/client-reports.js';
import { defaultLogger, type Logger } from '../observability/logger.js';
import { DEFAULT_RELEASE_VERSION } from '../config.js';
import type { Handlers } from '../pipeline/registry.js';
import { privacyHandlers } from '../privacy/index.js';
import { problemHandlers } from '../problems/index.js';
import { decisionsHandlers } from '../decisions/index.js';
import { todayHandlers } from '../today/index.js';
import { createAdjustmentEntry } from '../pool/create-adjustment-entry.js';
import { createOpeningEntry } from '../pool/create-opening-entry.js';
import { createReturnEntry } from '../pool/create-return-entry.js';
import { listPoolEntries } from '../pool/list-pool-entries.js';
import { readCustodySummary } from '../pool/read-custody-summary.js';
import { readGoldWithKarigar } from '../pool/read-gold-with-karigar.js';
import { readPoolBalance } from '../pool/read-pool-balance.js';
import { checkHuid } from '../reference/check-huid.js';
import { createReferenceEntry } from '../reference/create-reference-entry.js';
import { createSubType } from '../reference/create-sub-type.js';
import { listReference } from '../reference/list-reference.js';
import { listSubTypes } from '../reference/list-sub-types.js';
import { reserveTagNumber } from '../reference/reserve-tag-number.js';
import { updateReferenceEntry } from '../reference/update-reference-entry.js';
import { updateSubType } from '../reference/update-sub-type.js';
import { scaleHandlers } from '../scales/index.js';
import { listSettingChanges } from '../settings/list-setting-changes.js';
import { readSettings } from '../settings/read-settings.js';
import { setSetting } from '../settings/set-setting.js';
import { scrapHandlers } from '../scrap/index.js';
import { approvalHandlers } from '../approvals/index.js';
import { estimateHandlers } from '../estimates/index.js';
import { setHandlers } from '../sets/index.js';
import { stockHandlers } from '../stock/index.js';
import { createUserHandlers, type UserHandlerDeps } from '../users/index.js';
import { createWhatsAppHandlers } from '../whatsapp/index.js';
import type { WhatsAppProvider } from '../whatsapp/provider.js';
import { createBroadcastHandlers } from '../broadcast/index.js';
import { showcaseLinkKey } from '../broadcast/showcase-link-token.js';
import { createWishHandlers } from '../wishes/index.js';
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
  listReference,
  createReferenceEntry,
  updateReferenceEntry,
  listSubTypes,
  createSubType,
  updateSubType,
  reserveTagNumber,
  checkHuid,
  listMyNotifications,
  markNotificationRead,
  readNotificationDelivery,
};

export interface ServiceHandlerDeps extends UserHandlerDeps, EditHandlerDeps {
  /** The WhatsApp provider for template registration (EP-12-S2); unset when WhatsApp is disabled. */
  whatsappProvider?: WhatsAppProvider;
  /** Where client error reports are written (EP-37-S3); defaults to stdout JSON lines. */
  logger?: Logger;
  /** The deployed release named in client error reports (RELEASE_VERSION). */
  release?: string;
  /** SESSION_SECRET, from which the showcase link tokens are derived (EP-34); a send with pieces needs it. */
  showcaseLinkSecret?: string;
}
/**
 * Every production handler, including the user operations, which need the account mailer (EP-05),
 * the live channel's operations (EP-07), the WhatsApp template operations (EP-12) and the client
 * reports, which need the logger and release (EP-37), and the edit token steps, which need the
 * pool, the token key, the limits and the token sender (EP-25).
 */
export function createServiceHandlers(deps: ServiceHandlerDeps): Handlers<typeof contract> {
  const reports = createClientReportHandlers({ logger: deps.logger ?? defaultLogger, release: deps.release ?? DEFAULT_RELEASE_VERSION });
  return {
    ...handlers,
    ...createUserHandlers(deps),
    ...createKarigarHandlers(deps),
    ...createDesignHandlers(deps),
    ...createJobHandlers(deps),
    ...karigarPortalHandlers,
    ...parcelHandlers,
    ...problemHandlers,
    ...decisionsHandlers,
    ...todayHandlers,
    ...stockHandlers,
    ...setHandlers,
    ...scrapHandlers,
    ...approvalHandlers,
    ...estimateHandlers,
    ...createEditHandlers(deps),
    ...customerHandlers,
    ...leadHandlers,
    ...privacyHandlers,
    ...scaleHandlers,
    ...liveHandlers,
    ...createWhatsAppHandlers({ provider: deps.whatsappProvider }),
    ...createWishHandlers({ provider: deps.whatsappProvider }),
    ...createBroadcastHandlers({
      key: deps.showcaseLinkSecret ? showcaseLinkKey(deps.showcaseLinkSecret) : undefined,
      appUrl: deps.appUrl,
    }),
    ...reports,
  };
}
