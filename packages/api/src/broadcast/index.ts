/**
 * Broadcasts (EP-34): the audience count, the fixed message templates, the in-stock piece picker,
 * drafts, the preview, Send, schedule and cancel, the status read and the draft made from the
 * ageing alert, and the showcase: draft, read, send to one person or an audience, and the picker of
 * opted-in customers. The public showcase link is made and revoked here (showcase-link.ts) and read
 * by the no-session router (public-showcase-router.ts). startBroadcast is exported for the showcase send.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { createBroadcastDraft, updateBroadcastDraft } from './broadcast-draft.js';
import { countAudience } from './count-audience.js';
import { createBroadcastFromAgeingAlert } from './create-broadcast-from-ageing.js';
import { listBroadcastTemplates } from './list-broadcast-templates.js';
import { listOptedInCustomers } from './list-opted-in-customers.js';
import { listShareablePieces } from './list-shareable-pieces.js';
import { readBroadcastDraft } from './read-broadcast-draft.js';
import { readLatestBroadcast } from './read-latest-broadcast.js';
import { readBroadcastPreview } from './read-broadcast-preview.js';
import { readBroadcastStatus } from './read-broadcast-status.js';
import { cancelScheduledBroadcast, scheduleBroadcast } from './schedule-broadcast.js';
import { createSendBroadcast } from './send-broadcast.js';
import { createSendShowcase } from './send-showcase.js';
import { createShowcaseLink, revokeShowcaseLink } from './showcase-link.js';
import { createShowcaseDraft, readShowcaseDraft, updateShowcaseDraft } from './showcase-draft.js';
import type { ShowcaseLinkConfig } from './start-broadcast.js';

export { startBroadcast } from './start-broadcast.js';
export type { ShowcaseLinkConfig } from './start-broadcast.js';

export function createBroadcastHandlers(link: ShowcaseLinkConfig): Handlers<typeof contract> {
  return {
    countAudience,
    listBroadcastTemplates,
    listShareablePieces,
    createBroadcastDraft,
    updateBroadcastDraft,
    readBroadcastDraft,
    readLatestBroadcast,
    readBroadcastPreview,
    sendBroadcast: createSendBroadcast(link),
    scheduleBroadcast,
    cancelScheduledBroadcast,
    readBroadcastStatus,
    createBroadcastFromAgeingAlert,
    createShowcaseDraft,
    updateShowcaseDraft,
    readShowcaseDraft,
    sendShowcase: createSendShowcase(link),
    createShowcaseLink: createShowcaseLink(link),
    revokeShowcaseLink,
    listOptedInCustomers,
  };
}
