/**
 * The customer operations (EP-17, EP-39). Staff and owner may add, edit, list, read, match,
 * record consent and list the consent history; only the owner erases (the central permission
 * check, which also refuses a karigar before any validation). `recordConsentEvent`, `findCustomerByPhone`, `recordOptOutReply` and
 * `consentAtSend` are the server functions EP-12, EP-28, EP-29, EP-33 and EP-34 call.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { createCustomer } from './create-customer.js';
import { eraseCustomer } from './erase-customer.js';
import { findCustomerByPhoneHandler } from './find-customer-by-phone.js';
import { listConsentHistory } from './list-consent-history.js';
import { listCustomers } from './list-customers.js';
import { readCustomer } from './read-customer.js';
import { readCustomerTerms } from './read-customer-terms.js';
import { recordConsent } from './record-consent.js';
import { setCustomerTerms } from './set-customer-terms.js';
import { updateCustomer } from './update-customer.js';

export { type ConsentAtSend, consentAtSend } from './consent-at-send.js';
export { findCustomerByPhone } from './customer-store.js';
export { type OptOutReply, type OptOutReplyOutcome, recordOptOutReply } from './opt-out-reply.js';
export { recordConsentEvent } from './record-consent.js';

export const customerHandlers: Handlers<typeof contract> = {
  createCustomer,
  updateCustomer,
  listCustomers,
  readCustomer,
  readCustomerTerms,
  setCustomerTerms,
  findCustomerByPhone: findCustomerByPhoneHandler,
  recordConsent,
  listConsentHistory,
  eraseCustomer,
};
