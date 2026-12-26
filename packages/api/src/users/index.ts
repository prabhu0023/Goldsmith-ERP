/**
 * The user operations (EP-05-S4 to S13). Owner only, by the central permission check; each
 * write locks the shop row first (see user-store.ts). createUser and resendActivation mail an
 * activation link, so they need the account mailer.
 */
import type { contract } from '@goldsmith/shared';
import type { AccountMailer } from '../auth/account-mail.js';
import { DEFAULT_ACCESS_REVIEW_INTERVAL_DAYS } from '../config.js';
import type { ErrorLog } from '../pipeline/api-errors.js';
import type { Handlers } from '../pipeline/registry.js';
import { createUserHandler } from './create-user.js';
import { deactivateUser } from './deactivate-user.js';
import { linkKarigar } from './link-karigar.js';
import { listUsers } from './list-users.js';
import { reactivateUser } from './reactivate-user.js';
import { readAccessReview } from './read-access-review.js';
import { recordAccessReviewHandler } from './record-access-review.js';
import { resendActivationHandler } from './resend-activation.js';
import { setUserQc } from './set-user-qc.js';
import { setUserTeams } from './set-user-teams.js';
import { unlockUser } from './unlock-user.js';
import { updateUserProfile } from './update-user-profile.js';
import { updateUserRole } from './update-user-role.js';

export interface UserHandlerDeps {
  mailer: AccountMailer;
  /** Days from one access review to the next (EP-39-S12); defaults to DEFAULT_ACCESS_REVIEW_INTERVAL_DAYS. */
  accessReviewIntervalDays?: number;
  /** Base of the activation link. */
  appUrl: string;
  /** Where a failed send is logged. */
  log?: ErrorLog;
}

export { ACCESS_REVIEW_REMINDER_JOB, accessReviewReminderJob } from './access-review-reminder.js';

export function createUserHandlers(deps: UserHandlerDeps): Handlers<typeof contract> {
  return {
    createUser: createUserHandler(deps),
    resendActivation: resendActivationHandler(deps),
    updateUserProfile,
    updateUserRole,
    setUserQc,
    setUserTeams,
    deactivateUser,
    reactivateUser,
    unlockUser,
    linkKarigar,
    listUsers,
    readAccessReview,
    recordAccessReview: recordAccessReviewHandler({
      intervalDays: deps.accessReviewIntervalDays ?? DEFAULT_ACCESS_REVIEW_INTERVAL_DAYS,
    }),
  };
}
