import nodemailer, { type Transporter } from 'nodemailer';
import type { Logger } from '../logger.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailSender {
  readonly configured: boolean;
  send(message: EmailMessage): Promise<void>;
}

export function createEmailSender(options: {
  smtpUrl: string | undefined;
  from: string;
  nodeEnv: string;
  logger: Logger;
}): EmailSender {
  const { smtpUrl, from, nodeEnv, logger } = options;

  let transporter: Transporter | null = null;
  if (smtpUrl) {
    transporter = nodemailer.createTransport(smtpUrl);
  }

  return {
    configured: transporter !== null,
    async send(message: EmailMessage) {
      if (transporter) {
        await transporter.sendMail({
          from,
          to: message.to,
          subject: message.subject,
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
        });
        logger.info({ subject: message.subject }, 'Email sent via SMTP');
        return;
      }

      if (nodeEnv === 'production') {
        logger.warn(
          { subject: message.subject },
          'SMTP_URL not configured in production; email link was not delivered',
        );
        return;
      }

      // Development-only convenience per SPEC §5: print email links to server log.
      logger.info(
        { to: message.to, subject: message.subject, body: message.text },
        'DEV EMAIL (SMTP_URL not configured)',
      );
    },
  };
}
