import { languageOf } from 'src/users/repairer-decision-email';
import { escapeHtml } from './invitation-email';

type Wording = {
  subject: string;
  body: string;
  aDevice: string;
  terms: string;
  link: string;
};

const WORDING: Record<string, Wording> = {
  en: {
    subject: '{from} is passing a device on to you on Service Hub',
    body: '{from} is passing {device} on to you (code {code}). By accepting it, you receive the device and its history on Service Hub.',
    aDevice: 'a device',
    terms:
      'The transfer is valid for 14 days, and only for an account with this email address.',
    link: 'Accept or decline',
  },
  fr: {
    subject: '{from} vous transfère un appareil sur le Service Hub',
    body: "{from} vous transfère {device} (code {code}). En l'acceptant, vous recevez l'appareil et son historique sur le Service Hub.",
    aDevice: 'un appareil',
    terms:
      'Le transfert vaut 14 jours, et seulement pour un compte à cette adresse e-mail.',
    link: 'Accepter ou refuser',
  },
  nl: {
    subject: '{from} draagt een toestel aan u over op Service Hub',
    body: '{from} draagt {device} aan u over (code {code}). Als u het aanvaardt, ontvangt u het toestel en de geschiedenis ervan op Service Hub.',
    aDevice: 'een toestel',
    terms:
      'De overdracht is 14 dagen geldig, en alleen voor een account met dit e-mailadres.',
    link: 'Aanvaarden of weigeren',
  },
  de: {
    subject: '{from} überträgt Ihnen ein Gerät auf Service Hub',
    body: '{from} überträgt Ihnen {device} (Code {code}). Wenn Sie es annehmen, erhalten Sie das Gerät und seinen Verlauf auf Service Hub.',
    aDevice: 'ein Gerät',
    terms:
      'Die Übertragung gilt 14 Tage und nur für ein Konto mit dieser E-Mail-Adresse.',
    link: 'Annehmen oder ablehnen',
  },
};

/**
 * The email offering a device to someone, in the sender's language: who
 * sends it, which device, and the link to answer.
 */
export function transferEmail(
  language: string | null | undefined,
  details: { from: string; device: string | null; code: string; url: string },
): { subject: string; text: string; html: string } {
  const words = WORDING[languageOf(language) ?? 'en'];
  // A function: a name with "$&" in it is not a replacement pattern.
  const fill = (template: string, from: string, device: string) =>
    template
      .replace('{from}', () => from)
      .replace('{device}', () => device)
      .replace('{code}', () => details.code);
  const device = details.device ?? words.aDevice;
  return {
    subject: fill(words.subject, details.from, device),
    text: [
      fill(words.body, details.from, device),
      words.terms,
      `${words.link}: ${details.url}`,
    ].join('\n\n'),
    html: [
      `<p>${fill(
        words.body,
        `<strong>${escapeHtml(details.from)}</strong>`,
        details.device ? `<strong>${escapeHtml(details.device)}</strong>` : device,
      )}</p>`,
      `<p>${words.terms}</p>`,
      `<p><a href="${details.url}">${words.link}</a></p>`,
    ].join(''),
  };
}
