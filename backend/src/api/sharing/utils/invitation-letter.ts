import type { Locale } from '@gridly/shared/contracts';
import type { MailMessage } from '#internal/mail/mail.service.js';

export interface InvitationDetails {
  to: string;
  token: string;
  locale: Locale;
  ownerName: string;
  sheetName: string;
}

type Wording = (details: InvitationDetails, link: string) => { subject: string; lines: string[] };

const WORDING: Record<Locale, Wording> = {
  uk: ({ ownerName, sheetName }, link) => ({
    subject: `Запрошення до таблиці «${sheetName}»`,
    lines: [
      `${ownerName} запрошує вас до таблиці «${sheetName}» у Gridly.`,
      `Щоб приєднатися, відкрийте посилання: ${link}`,
      'Посилання діє лише для цієї адреси. Якщо ви не чекали на цей лист, просто не зважайте на нього.',
    ],
  }),
  en: ({ ownerName, sheetName }, link) => ({
    subject: `Invitation to the sheet “${sheetName}”`,
    lines: [
      `${ownerName} invites you to the sheet “${sheetName}” in Gridly.`,
      `To join, open this link: ${link}`,
      'The link works only for this address. If you did not expect this email, you can ignore it.',
    ],
  }),
};

export class InvitationLetter {
  constructor(private readonly appUrl: string) {}

  write(details: InvitationDetails): MailMessage {
    const link = `${this.appUrl}/invite#${details.token}`;
    const { subject, lines } = WORDING[details.locale](details, link);
    return { to: details.to, subject, text: lines.join('\n\n'), link };
  }
}
