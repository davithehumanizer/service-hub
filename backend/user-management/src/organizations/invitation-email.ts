import { languageOf } from 'src/users/repairer-decision-email';
import type { OrganizationRole } from './organization-member.entity';

type Wording = {
  subject: string;
  body: string;
  role: Record<OrganizationRole, string>;
  terms: string;
  link: string;
};

const WORDING: Record<string, Wording> = {
  en: {
    subject: 'Join {name} on Service Hub',
    body: 'You are invited to join {name} on Service Hub as {role}, to track its devices with its team.',
    role: { manager: 'a manager', member: 'a member' },
    terms:
      'The invitation is valid for 7 days, and only for an account with this email address.',
    link: 'Accept or decline',
  },
  fr: {
    subject: 'Rejoignez {name} sur le Service Hub',
    body: 'Vous êtes invité à rejoindre {name} sur le Service Hub en tant que {role}, pour suivre ses appareils avec son équipe.',
    role: { manager: 'responsable', member: 'membre' },
    terms:
      "L'invitation vaut 7 jours, et seulement pour un compte à cette adresse e-mail.",
    link: 'Accepter ou refuser',
  },
  nl: {
    subject: 'Word lid van {name} op Service Hub',
    body: 'U bent uitgenodigd om lid te worden van {name} op Service Hub als {role}, om samen met het team de toestellen te volgen.',
    role: { manager: 'beheerder', member: 'lid' },
    terms:
      'De uitnodiging is 7 dagen geldig, en alleen voor een account met dit e-mailadres.',
    link: 'Aanvaarden of weigeren',
  },
  de: {
    subject: 'Treten Sie {name} auf Service Hub bei',
    body: 'Sie sind eingeladen, {name} auf Service Hub als {role} beizutreten, um die Geräte gemeinsam mit dem Team zu verfolgen.',
    role: { manager: 'Verantwortliche Person', member: 'Mitglied' },
    terms:
      'Die Einladung gilt 7 Tage und nur für ein Konto mit dieser E-Mail-Adresse.',
    link: 'Annehmen oder ablehnen',
  },
};

/** The organization's name is typed by an administrator: never markup. */
export const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ] as string,
  );

/** The email inviting someone into an organization, in the inviter's language. */
export function invitationEmail(
  language: string | null | undefined,
  details: { organization: string; role: OrganizationRole; url: string },
): { subject: string; text: string; html: string } {
  const words = WORDING[languageOf(language) ?? 'en'];
  // A function: a name with "$&" in it is not a replacement pattern.
  const fill = (template: string, name: string) =>
    template
      .replace('{name}', () => name)
      .replace('{role}', () => words.role[details.role]);
  return {
    subject: fill(words.subject, details.organization),
    text: [
      fill(words.body, details.organization),
      words.terms,
      `${words.link}: ${details.url}`,
    ].join('\n\n'),
    html: [
      `<p>${fill(words.body, `<strong>${escapeHtml(details.organization)}</strong>`)}</p>`,
      `<p>${words.terms}</p>`,
      `<p><a href="${details.url}">${words.link}</a></p>`,
    ].join(''),
  };
}
