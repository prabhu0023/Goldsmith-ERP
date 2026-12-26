/**
 * The operation contract shared by web and api (EP-03-S1). `OperationInput` types what the web
 * sends, `OperationArgs` what the api handler receives after validation, `OperationResult` the
 * success body.
 */
import { z } from 'zod';
import { accessReviewOperations } from './access-review-contract.js';
import { auditOperations } from './audit-contract.js';
import { okResult, pageInput, pageResult } from './contract-fields.js';
import { customerOperations } from './customers-contract.js';
import { deletionRequestOperations } from './deletion-requests-contract.js';
import { leadOperations } from './leads-contract.js';
import { leadRoutingOperations } from './lead-routing-contract.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
import { settingsOperations } from './settings-contract.js';
import { liveOperations } from './live-contract.js';
import { notificationOperations } from './notifications-contract.js';
import { observabilityOperations } from './observability-contract.js';
import { whatsappOperations } from './whatsapp-contract.js';
import { wishOperations } from './wishes-contract.js';
import { broadcastOperations } from './broadcast-contract.js';
import { pieceOperations } from './pieces-contract.js';
import { approvalOperations } from './approvals-contract.js';
import { estimateOperations } from './estimates-contract.js';
import { scrapOperations } from './scrap-contract.js';
import { stockOutOperations } from './stock-out-contract.js';
import { setOperations } from './set-contract.js';
import { poolOperations } from './pool-contract.js';
import { karigarOperations } from './karigars-contract.js';
import { scaleOperations } from './scales-contract.js';
import { userOperations } from './users-contract.js';
import { filesContract } from './files-contract.js';
import { designOperations } from './designs-contract.js';
import { editOperations } from './edits-contract.js';
import { referenceOperations } from './reference-contract.js';
import { categorySubTypeOperations } from './category-sub-types-contract.js';
import { jobOperations } from './jobs-contract.js';
import { karigarPortalOperations } from './karigar-portal-contract.js';
import { parcelOperations } from './parcels-contract.js';
import { matchGateOperations } from './match-gate-contract.js';
import { problemOperations } from './problems-contract.js';
import { decisionsOperations } from './decisions-contract.js';
import { todayOperations } from './today-contract.js';

/** Bumped when an operation's input or result changes shape. */
export const CONTRACT_VERSION = '1.0.0';

export const contract = {
  markLeadLost: defineOperation({
    name: 'markLeadLost',
    kind: 'command',
    input: z.object({
      leadId: z.string().trim().min(1),
      reason: z.string().optional(),
    }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  listJobRuns: defineOperation({
    name: 'listJobRuns',
    kind: 'list',
    input: z.object({
      ...pageInput,
      result: z.enum(['ok', 'retrying', 'failed']).optional(),
      jobName: z.string().trim().min(1).max(64).optional(),
    }),
    result: pageResult(
      z.object({
        id: z.string(),
        jobName: z.string(),
        scheduledAt: z.string(),
        scheduledAtLocal: z.string(),
        startedAt: z.string(),
        startedAtLocal: z.string(),
        finishedAt: z.string().nullable(),
        finishedAtLocal: z.string().nullable(),
        attempts: z.number().int(),
        result: z.enum(['ok', 'retrying', 'failed']).nullable(),
        errorText: z.string().nullable(),
      }),
    ),
    errors: ERROR_CODES,
  }),
  retryJobRun: defineOperation({
    name: 'retryJobRun',
    kind: 'command',
    input: z.object({
      runId: z.string().trim().min(1),
    }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  ...userOperations,
  ...customerOperations,
  ...leadOperations,
  ...leadRoutingOperations,
  ...deletionRequestOperations,
  ...accessReviewOperations,
  ...karigarOperations,
  ...pieceOperations,
  ...editOperations,
  ...stockOutOperations,
  ...approvalOperations,
  ...estimateOperations,
  ...setOperations,
  ...scrapOperations,
  ...poolOperations,
  ...scaleOperations,
  ...filesContract,
  ...settingsOperations,
  ...auditOperations,
  ...liveOperations,
  ...referenceOperations,
  ...categorySubTypeOperations,
  ...designOperations,
  ...notificationOperations,
  ...whatsappOperations,
  ...wishOperations,
  ...broadcastOperations,
  ...jobOperations,
  ...karigarPortalOperations,
  ...parcelOperations,
  ...matchGateOperations,
  ...problemOperations,
  ...decisionsOperations,
  ...todayOperations,
  ...observabilityOperations,
} as const;

export type OperationName = keyof typeof contract;
export type OperationInput<N extends OperationName> = z.input<(typeof contract)[N]['input']>;
export type OperationArgs<N extends OperationName> = z.output<(typeof contract)[N]['input']>;
export type OperationResult<N extends OperationName> = z.output<(typeof contract)[N]['result']>;
