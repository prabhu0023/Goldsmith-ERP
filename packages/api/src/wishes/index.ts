/**
 * Wishes (EP-33): the queue and Send now, the owner's senders and messages, the preview and the
 * sent list. Sending is the wish-send job (wish-send-job.ts); the
 * 9 am run (jobs/handlers/wishes-9am.ts) and Send now share queueWish.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import type { WhatsAppProvider } from '../whatsapp/provider.js';
import { listSentWishes } from './list-sent-wishes.js';
import { listWishesQueue } from './list-wishes-queue.js';
import { readWishPreview } from './read-wish-preview.js';
import { sendWishes } from './send-wishes.js';
import { updateWishSenders } from './update-wish-senders.js';
import { createUpdateWishTemplate } from './update-wish-template.js';
import { readWishSetup } from './wish-setup.js';
export { queueWish, WISH_SEND_JOB } from './queue-wish.js';
export { wishSendJob } from './wish-send-job.js';
/** `provider` registers a new message version with WhatsApp (EP-12); unset = WhatsApp off. */
export function createWishHandlers({ provider }: { provider?: WhatsAppProvider } = {}): Handlers<typeof contract> {
  return {
    listWishesQueue,
    sendWishes,
    readWishSetup,
    updateWishSenders,
    updateWishTemplate: createUpdateWishTemplate(provider),
    readWishPreview,
    listSentWishes,
  };
}
