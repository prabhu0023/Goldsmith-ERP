/**
 * Broadcasts (EP-34): the audience count, the fixed message templates, the in-stock piece picker,
 * drafts, the preview, Send, schedule and cancel, the status read and the draft made from the
 * ageing alert. Showcases come with their own stories. startBroadcast is exported for the showcase
 * send.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { createBroadcastDraft, updateBroadcastDraft } from './broadcast-draft.js';
import { countAudience } from './count-audience.js';
import { createBroadcastFromAgeingAlert } from './create-broadcast-from-ageing.js';
import { listBroadcastTemplates } from './list-broadcast-templates.js';
import { listShareablePieces } from './list-shareable-pieces.js';
import { readBroadcastDraft } from './read-broadcast-draft.js';
import { readBroadcastPreview } from './read-broadcast-preview.js';
import { readBroadcastStatus } from './read-broadcast-status.js';
import { cancelScheduledBroadcast, scheduleBroadcast } from './schedule-broadcast.js';
import { createSendBroadcast } from './send-broadcast.js';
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
    readBroadcastPreview,
    sendBroadcast: createSendBroadcast(link),
    scheduleBroadcast,
    cancelScheduledBroadcast,
    readBroadcastStatus,
    createBroadcastFromAgeingAlert,
  };
}
