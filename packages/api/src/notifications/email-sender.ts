/**
 * The email sender (EP-11-S12): one interface for notice emails and the EP-04 account emails.
 * Gmail (answered D4a) sends through smtp.gmail.com with an account and an app password from the
 * environment (GMAIL_USER, GMAIL_APP_PASSWORD); nothing else holds them and they are never
 * logged. Outside production without Gmail, the stub keeps messages in memory; in production
 * without Gmail every send fails, so the failure shows on the notification.
 */
import nodemailer from 'nodemailer';

export interface OutgoingEmail {
  to: string;
  /** The address as it may be logged, e.g. "s•••@example.com". */
  toMasked: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailSender {
  send(mail: OutgoingEmail): Promise<{ providerMessageId: string | null }>;
}

export interface GmailCredentials {
  user: string;
  appPassword: string;
}

/** The part of a nodemailer transport the sender uses (tests pass a fake). */
export interface MailTransport {
  sendMail(mail: { from: string; to: string; subject: string; text: string; html?: string }): Promise<{ messageId?: string }>;
}

export type CreateTransport = (options: { service: 'gmail'; auth: { user: string; pass: string } }) => MailTransport;

const defaultCreateTransport: CreateTransport = (options) => nodemailer.createTransport(options);

export function gmailEmailSender(credentials: GmailCredentials, createTransport: CreateTransport = defaultCreateTransport): EmailSender {
  const transport = createTransport({ service: 'gmail', auth: { user: credentials.user, pass: credentials.appPassword } });
  return {
    async send(mail) {
      const info = await transport.sendMail({
        from: `JGD <${credentials.user}>`,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        ...(mail.html === undefined ? {} : { html: mail.html }),
      });
      return { providerMessageId: info.messageId ?? null };
    },
  };
}

/** Keeps sent messages in memory (development, staging and tests). */
export class StubEmailSender implements EmailSender {
  readonly sent: OutgoingEmail[] = [];
  constructor(private readonly log: (line: string) => void = console.log) {}
  async send(mail: OutgoingEmail) {
    this.sent.push({ ...mail });
    this.log(`[mail stub] ${mail.subject} to ${mail.toMasked}`);
    return { providerMessageId: `mail-stub-${this.sent.length}` };
  }
}

export const disabledEmailSender: EmailSender = {
  async send() {
    throw new Error('Email is disabled: no sender is configured for this environment');
  },
};
