/**
 * The design master operations (EP-15-S10, S11). Owner and staff create designs, set a piece's
 * design and read them; only the owner updates one. All by the central permission check.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import type { UserHandlerDeps } from '../users/index.js';
import { countSoldOutDesigns } from './count-sold-out-designs.js';
import { createCreateDesign } from './create-design.js';
import { listDesigns } from './list-designs.js';
import { listSoldOutDesigns } from './list-sold-out-designs.js';
import { readDesign } from './read-design.js';
import { setPieceDesign } from './set-piece-design.js';
import { createUpdateDesign } from './update-design.js';
export function createDesignHandlers(deps: UserHandlerDeps): Handlers<typeof contract> {
  const log = (line: string) => (deps.log ?? console.error)(line, '');
  return {
    createDesign: createCreateDesign(log),
    updateDesign: createUpdateDesign(log),
    setPieceDesign,
    readDesign,
    listDesigns,
    countSoldOutDesigns,
    listSoldOutDesigns,
  };
}
