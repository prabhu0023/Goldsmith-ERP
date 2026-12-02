/**
 * Operational alert rules (EP-37-S5, S6): the kinds of alert the developer receives, and the
 * message kind a failed send is named by. Pure functions; the api raises the alerts.
 */

/** The message kinds a failed-send alert names (EP-37-S5, BR-37-6). */
export const SEND_MESSAGE_KINDS = ['edit token', 'wish', 'broadcast', 'alert'] as const;
export type SendMessageKind = (typeof SEND_MESSAGE_KINDS)[number];

/**
 * The message kind of a notification kind: `edit_token*` is an edit token, `wish*` a wish,
 * `broadcast*` a broadcast, and every other notice an alert.
 */
export function sendMessageKind(notificationKind: string): SendMessageKind {
  if (notificationKind.startsWith('edit_token')) return 'edit token';
  if (notificationKind.startsWith('wish')) return 'wish';
  if (notificationKind.startsWith('broadcast')) return 'broadcast';
  return 'alert';
}

/** Every alert kind (letters and underscores only, like audit kinds). */
export const ALERT_KINDS = [
  'send_failed',
  'email_failed',
  'job_failed',
  'job_missed',
  'uptime_down',
  'live_latency',
  'backup_failed',
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export type AlertSeverity = 'high' | 'normal';
