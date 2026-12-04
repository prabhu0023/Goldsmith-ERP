import type { APIRequestContext } from '@playwright/test';
import { API_URL } from './env.ts';
/**
 * One operation through the web origin's /api proxy, as the app calls it, with the page's session.
 * For setup only: the step a spec tests is always driven through the screen.
 */
export async function callOp<T = unknown>(request: APIRequestContext, op: string, input: unknown): Promise<T> {
  const answer = await request.post(`/api/ops/${op}`, {
    data: input,
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
  const body = (await answer.json()) as T & { message?: string; code?: string };
  if (!answer.ok()) throw new Error(`${op} refused: ${body.code ?? answer.status()} ${body.message ?? ''}`);
  return body;
}
interface MailboxMessage {
  to: string;
  subject: string;
  link: string;
}
/** The newest dev-mailbox message to an address; its link is rewritten onto the web URL under test. */
export async function mailboxLink(request: APIRequestContext, to: string): Promise<string> {
  const answer = await request.get(`${API_URL}/dev/mailbox.json`);
  const { messages } = (await answer.json()) as { messages: MailboxMessage[] };
  const mine = messages.filter((m) => m.to === to);
  const link = mine.at(-1)?.link;
  if (!link) throw new Error(`No mail for ${to} in the dev mailbox`);
  const url = new URL(link);
  return `${url.pathname}${url.search}${url.hash}`;
}
