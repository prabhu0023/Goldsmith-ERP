/**
 * Notification rules (EP-11): groups, channels, delivery status order, template rendering, quiet
 * hours for WhatsApp and channel routing. Pure functions; the api is the authority and the web may
 * use the same code to show a notice.
 *
 * Template variables: a variable whose name ends in `G` holds integer units of 0.0001 g and is
 * shown as grams with four decimals ("447.1620"); one ending in `Mg` holds the same units and is
 * shown as milligrams ("138", "138.5"). Weights are never stored as text (EP-02-S2). Every other
 * variable is shown as it is.
 */
import { addShopDays, shopDate, shopDateTime } from './shop-time.js';
import { STORED_UNITS_PER_G, unitsToGrams } from './weights.js';

/** The four kinds of answer a notice needs (BR-11-3), in the order the owner reads them. */
export const NOTICE_GROUPS = ['signature', 'stopped', 'late', 'info'] as const;
export type NoticeGroup = (typeof NOTICE_GROUPS)[number];

export const NOTIFICATION_CHANNELS = ['app', 'whatsapp', 'email'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const DELIVERY_STATUSES = ['queued', 'sent', 'delivered', 'read', 'failed'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

const STATUS_ORDER: Record<Exclude<DeliveryStatus, 'failed'>, number> = { queued: 0, sent: 1, delivered: 2, read: 3 };

/**
 * Whether a notification may move from `from` to `to` (EP-11-S13): forward only along queued,
 * sent, delivered, read. Failed is final, and only a row not yet delivered can fail.
 */
export function canAdvanceStatus(from: DeliveryStatus, to: DeliveryStatus): boolean {
  if (from === 'failed') return false;
  if (to === 'failed') return from === 'queued' || from === 'sent';
  return STATUS_ORDER[to] > STATUS_ORDER[from];
}

export class MissingVariableError extends Error {
  constructor(readonly variable: string) {
    super('missing variable');
    this.name = 'MissingVariableError';
  }
}

export type TemplateVariables = Readonly<Record<string, string | number>>;

/** Units of 0.0001 g as milligrams, integer maths only: 1380 -> "138", 1385 -> "138.5". */
export function unitsToMg(units: number): string {
  if (!Number.isSafeInteger(units)) throw new RangeError(`Weight units must be an integer: ${units}`);
  const perMg = STORED_UNITS_PER_G / 1000;
  const abs = Math.abs(units);
  const whole = Math.trunc(abs / perMg);
  const rest = abs % perMg;
  return `${units < 0 ? '-' : ''}${whole}${rest === 0 ? '' : `.${rest}`}`;
}

function formatVariable(name: string, value: string | number): string {
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    if (name.endsWith('Mg')) return unitsToMg(value);
    if (name.endsWith('G')) return unitsToGrams(value);
  }
  return String(value);
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);

/** The variable names a template uses, in order of first use. */
export function templateVariables(text: string): string[] {
  return [...new Set([...text.matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)].map((m) => m[1]))];
}

/**
 * Fill `{name}` placeholders from `vars` (EP-11-S2). A placeholder with no variable throws
 * MissingVariableError ("missing variable"). With `html`, each value is HTML-escaped (email).
 */
export function renderTemplate(text: string, vars: TemplateVariables, opts: { html?: boolean } = {}): string {
  return text.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (_match, name: string) => {
    if (!Object.hasOwn(vars, name)) throw new MissingVariableError(name);
    const shown = formatVariable(name, vars[name]);
    return opts.html ? escapeHtml(shown) : shown;
  });
}

/** WhatsApp quiet hours (answered for EP-11): from 21:00 to 09:00 Asia/Kolkata nothing is sent. */
export const QUIET_HOURS = { fromHour: 21, untilHour: 9 } as const;

/** When a WhatsApp notice created at `atMs` may be sent: at once, or at the next 09:00 shop time. */
export function whatsappSendAt(atMs: number): number {
  const today = shopDate(atMs);
  const morning = shopDateTime(today, QUIET_HOURS.untilHour, 0);
  if (atMs < morning) return morning;
  if (atMs >= shopDateTime(today, QUIET_HOURS.fromHour, 0)) return shopDateTime(addShopDays(today, 1), QUIET_HOURS.untilHour, 0);
  return atMs;
}

export interface ChannelPreference {
  whatsapp: boolean;
  app: boolean;
  email: boolean;
}

export interface RouteInput {
  group: NoticeGroup;
  /** The recipient's role's channel setting (owner: notifyChannels; staff and karigar: their own). */
  channels: ChannelPreference;
  /** Whether the recipient has a usable email address. */
  hasEmail: boolean;
  /** The template's WhatsApp template reference; null when the kind has none. */
  whatsappRef: string | null;
}

/**
 * The channels one recipient gets a row on (EP-11-S9, S12 AC3, S13 AC4). The app row is always
 * there, so every notice shows in the list even with every channel off. Info-group notices go
 * to the app only. WhatsApp needs a template reference; email needs an address.
 */
export function routeChannels({ group, channels, hasEmail, whatsappRef }: RouteInput): NotificationChannel[] {
  const out: NotificationChannel[] = ['app'];
  if (group === 'info') return out;
  if (channels.whatsapp && whatsappRef !== null) out.push('whatsapp');
  if (channels.email && hasEmail) out.push('email');
  return out;
}

/**
 * The only variables a karigar's notice may use (EP-11-S8 AC4, BR-11-8): no price, customer,
 * lead or stock detail.
 */
export const KARIGAR_SAFE_VARIABLES = ['jobId', 'pieceName', 'status', 'dueDate', 'overdueDays', 'targetGrossG', 'targetNetG'] as const;
