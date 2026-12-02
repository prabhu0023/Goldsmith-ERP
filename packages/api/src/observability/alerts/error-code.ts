/**
 * The error code an alert carries (EP-37-S5 AC2): the thrown value's `code` (a provider or
 * transport code such as EAUTH, or a WhatsApp error number) or its `responseCode` (an SMTP reply
 * such as 550), when it is a short plain token; otherwise `send_error`. Never the message text.
 */
const PLAIN_CODE = /^[A-Za-z0-9_.-]{1,40}$/;

export const UNKNOWN_ERROR_CODE = 'send_error';

export function errorCodeOf(err: unknown): string {
  if (typeof err !== 'object' || err === null) return UNKNOWN_ERROR_CODE;
  const { code, responseCode } = err as { code?: unknown; responseCode?: unknown };
  for (const raw of [code, responseCode]) {
    if ((typeof raw === 'string' || typeof raw === 'number') && PLAIN_CODE.test(String(raw))) return String(raw);
  }
  return UNKNOWN_ERROR_CODE;
}
