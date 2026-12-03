/**
 * Broadcasts (EP-34): the audience count, the fixed message templates, the in-stock piece picker,
 * drafts and the preview. Sends, schedules and showcases come with their own stories.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { createBroadcastDraft, updateBroadcastDraft } from './broadcast-draft.js';
import { countAudience } from './count-audience.js';
import { listBroadcastTemplates } from './list-broadcast-templates.js';
import { listShareablePieces } from './list-shareable-pieces.js';
import { readBroadcastDraft } from './read-broadcast-draft.js';
import { readBroadcastPreview } from './read-broadcast-preview.js';

export function createBroadcastHandlers(): Handlers<typeof contract> {
  return {
    countAudience,
    listBroadcastTemplates,
    listShareablePieces,
    createBroadcastDraft,
    updateBroadcastDraft,
    readBroadcastDraft,
    readBroadcastPreview,
  };
}
