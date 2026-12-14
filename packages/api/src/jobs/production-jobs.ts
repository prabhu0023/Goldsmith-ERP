/** The jobs the api's scheduler runs (EP-10). */
import { approvalOverdueJob } from './handlers/approval-overdue.js';
import { editTokenExpiryJob } from './handlers/edit-token-expiry.js';
import { karigarOverdueJob } from './handlers/karigar-overdue.js';
import { leadSlaBreachJob, leadSlaTimersJob } from './handlers/lead-sla.js';
import { wishesJob } from './handlers/wishes-9am.js';
import type { JobDefinition } from './job-definition.js';
import { approvalReturnReminderJob } from '../approvals/return-reminder-job.js';
import { leadEscalationJob } from '../notifications/lead-escalation.js';
import { whatsappLeadBackfillJob } from '../whatsapp/lead-backfill.js';
import { opsRetentionJob } from '../observability/ops-retention.js';

export const productionJobs: JobDefinition[] = [
  leadSlaTimersJob,
  leadSlaBreachJob,
  karigarOverdueJob,
  editTokenExpiryJob,
  wishesJob,
  leadEscalationJob,
  whatsappLeadBackfillJob,
  approvalReturnReminderJob,
  approvalOverdueJob,
  // LOG_RETENTION_DAYS is applied by index.ts; the default (30 days) is used elsewhere.
  opsRetentionJob(),
];
