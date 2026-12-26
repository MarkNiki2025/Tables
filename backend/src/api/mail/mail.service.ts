import { Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { z } from 'zod';

const SMTP_HOST = 'smtp.gmail.com';
const SMTP_PORT = 465;
const SEND_TIMEOUT_MS = 10_000;

const smtpFailureSchema = z.object({
  code: z.string().optional(),
  responseCode: z.number().optional(),
});

export interface MailOptions {
  user: string | undefined;
  password: string | undefined;
  from: string | undefined;
  logsUnsentLinks: boolean;
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  link: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter | undefined;

  constructor(private readonly options: MailOptions) {
    const { user, password } = options;
    if (user === undefined || password === undefined) return;
    this.transporter = createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: true,
      auth: { user, pass: password },
    });
  }

  async send({ to, subject, text, link }: MailMessage): Promise<boolean> {
    if (!this.transporter) {
      if (this.options.logsUnsentLinks) {
        this.logger.log(`Email is not configured, open the link yourself: ${link}`);
      }
      return false;
    }
    try {
      await this.transporter.sendMail({
        from: this.options.from ?? this.options.user,
        to,
        subject,
        text,
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      return true;
    } catch (failure) {
      this.logger.error(`Email was not sent: ${describeFailure(failure)}`);
      return false;
    }
  }
}

function describeFailure(failure: unknown): string {
  const { code, responseCode } = smtpFailureSchema.safeParse(failure).data ?? {};
  return [code ?? 'unknown reason', responseCode].filter(Boolean).join(' ');
}
