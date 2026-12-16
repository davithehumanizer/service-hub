import { languageOf } from 'src/users/repairer-decision-email';
import { escapeHtml } from './invitation-email';
import type { OrganizationType } from './organization-request.entity';

type Mail = { subject: string; text: string; html: string };

type Wording = {
  type: Record<OrganizationType, string>;
  request: {
    subject: string;
    body: string;
    fields: {
      name: string;
      code: string;
      type: string;
      city: string;
      website: string;
      vatNumber: string;
      message: string;
    };
    link: string;
  };
  approved: { subject: string; body: string; next: string; link: string };
  rejected: {
    subject: string;
    body: string;
    reason: string;
    again: string;
    link: string;
  };
};

const WORDING: Record<string, Wording> = {
  en: {
    type: {
      repair_workshop: 'Repair workshop',
      refurbisher: 'Refurbishing centre',
      reuse_shop: 'Reuse shop',
      other: 'Other',
    },
    request: {
      subject: 'Organization request: {name}',
      body: '{who} asks for an organization on Service Hub.',
      fields: {
        name: 'Name',
        code: 'Code',
        type: 'Type',
        city: 'City',
        website: 'Website',
        vatNumber: 'VAT number',
        message: 'Message',
      },
      link: 'Review the request',
    },
    approved: {
      subject: '{name} is ready on Service Hub',
      body: 'Your request was accepted: {name} ({code}) is created, and you are its manager.',
      next: 'You can now register its devices and invite your team.',
      link: 'Open device tracking',
    },
    rejected: {
      subject: 'Your organization request: {name}',
      body: 'Your request to create {name} on Service Hub was not accepted.',
      reason: 'Reason given',
      again: 'You can send a new request.',
      link: 'See your request',
    },
  },
  fr: {
    type: {
      repair_workshop: 'Atelier de réparation',
      refurbisher: 'Centre de reconditionnement',
      reuse_shop: 'Ressourcerie',
      other: 'Autre',
    },
    request: {
      subject: "Demande d'organisation : {name}",
      body: '{who} demande une organisation sur le Service Hub.',
      fields: {
        name: 'Nom',
        code: 'Sigle',
        type: 'Type',
        city: 'Ville',
        website: 'Site web',
        vatNumber: 'N° de TVA',
        message: 'Message',
      },
      link: 'Examiner la demande',
    },
    approved: {
      subject: '{name} est prête sur le Service Hub',
      body: 'Votre demande est acceptée : {name} ({code}) est créée, et vous en êtes responsable.',
      next: 'Vous pouvez maintenant enregistrer ses appareils et inviter votre équipe.',
      link: 'Ouvrir le suivi des appareils',
    },
    rejected: {
      subject: "Votre demande d'organisation : {name}",
      body: "Votre demande de création de {name} sur le Service Hub n'a pas été acceptée.",
      reason: 'Motif indiqué',
      again: 'Vous pouvez faire une nouvelle demande.',
      link: 'Voir votre demande',
    },
  },
  nl: {
    type: {
      repair_workshop: 'Herstelatelier',
      refurbisher: 'Refurbishingcentrum',
      reuse_shop: 'Kringwinkel',
      other: 'Andere',
    },
    request: {
      subject: 'Aanvraag voor een organisatie: {name}',
      body: '{who} vraagt een organisatie aan op Service Hub.',
      fields: {
        name: 'Naam',
        code: 'Code',
        type: 'Type',
        city: 'Gemeente',
        website: 'Website',
        vatNumber: 'Btw-nummer',
        message: 'Bericht',
      },
      link: 'De aanvraag bekijken',
    },
    approved: {
      subject: '{name} staat klaar op Service Hub',
      body: 'Uw aanvraag is aanvaard: {name} ({code}) is aangemaakt, en u bent de beheerder.',
      next: 'U kunt nu de toestellen registreren en uw team uitnodigen.',
      link: 'Toestellen volgen openen',
    },
    rejected: {
      subject: 'Uw aanvraag voor een organisatie: {name}',
      body: 'Uw aanvraag om {name} aan te maken op Service Hub is niet aanvaard.',
      reason: 'Opgegeven reden',
      again: 'U kunt een nieuwe aanvraag indienen.',
      link: 'Uw aanvraag bekijken',
    },
  },
  de: {
    type: {
      repair_workshop: 'Reparaturwerkstatt',
      refurbisher: 'Aufbereitungszentrum',
      reuse_shop: 'Gebrauchtwarenkaufhaus',
      other: 'Andere',
    },
    request: {
      subject: 'Antrag auf eine Organisation: {name}',
      body: '{who} beantragt eine Organisation auf Service Hub.',
      fields: {
        name: 'Name',
        code: 'Kürzel',
        type: 'Art',
        city: 'Ort',
        website: 'Website',
        vatNumber: 'USt-IdNr.',
        message: 'Nachricht',
      },
      link: 'Antrag prüfen',
    },
    approved: {
      subject: '{name} ist auf Service Hub bereit',
      body: 'Ihr Antrag wurde angenommen: {name} ({code}) ist angelegt, und Sie sind die verantwortliche Person.',
      next: 'Sie können jetzt ihre Geräte erfassen und Ihr Team einladen.',
      link: 'Geräteverfolgung öffnen',
    },
    rejected: {
      subject: 'Ihr Antrag auf eine Organisation: {name}',
      body: 'Ihr Antrag, {name} auf Service Hub anzulegen, wurde nicht angenommen.',
      reason: 'Angegebener Grund',
      again: 'Sie können einen neuen Antrag stellen.',
      link: 'Ihren Antrag ansehen',
    },
  },
};

const wordingOf = (language: string | null | undefined) =>
  WORDING[languageOf(language) ?? 'en'];

// A function: a value with "$&" in it is not a replacement pattern.
const fill = (template: string, values: Record<string, string>) =>
  Object.entries(values).reduce(
    (text, [key, value]) => text.replace(`{${key}}`, () => value),
    template,
  );

const escaped = (values: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      `<strong>${escapeHtml(value)}</strong>`,
    ]),
  );

export interface RequestDetails {
  name: string;
  code: string;
  type: OrganizationType;
  city: string;
  website: string | null;
  vatNumber: string | null;
  message: string | null;
}

/** To an administrator, in their language: what is asked, and by whom. */
export function organizationRequestEmail(
  language: string | null | undefined,
  details: RequestDetails & { requester: string; url: string },
): Mail {
  const words = wordingOf(language);
  const { fields } = words.request;
  const rows: Array<[string, string | null]> = [
    [fields.name, details.name],
    [fields.code, details.code],
    [fields.type, words.type[details.type]],
    [fields.city, details.city],
    [fields.website, details.website],
    [fields.vatNumber, details.vatNumber],
    [fields.message, details.message],
  ];
  const given = rows.filter((row): row is [string, string] => !!row[1]);
  return {
    subject: fill(words.request.subject, { name: details.name }),
    text: [
      fill(words.request.body, { who: details.requester }),
      given.map(([label, value]) => `${label}: ${value}`).join('\n'),
      `${words.request.link}: ${details.url}`,
    ].join('\n\n'),
    html: [
      `<p>${fill(words.request.body, escaped({ who: details.requester }))}</p>`,
      `<ul>${given
        .map(([label, value]) => `<li>${label}: ${escapeHtml(value)}</li>`)
        .join('')}</ul>`,
      `<p><a href="${details.url}">${words.request.link}</a></p>`,
    ].join(''),
  };
}

/** To its author: the organization exists, and they run it. */
export function requestApprovedEmail(
  language: string | null | undefined,
  details: { name: string; code: string; url: string },
): Mail {
  const words = wordingOf(language).approved;
  const values = { name: details.name, code: details.code };
  return {
    subject: fill(words.subject, { name: details.name }),
    text: [
      fill(words.body, values),
      words.next,
      `${words.link}: ${details.url}`,
    ].join('\n\n'),
    html: [
      `<p>${fill(words.body, escaped(values))}</p>`,
      `<p>${words.next}</p>`,
      `<p><a href="${details.url}">${words.link}</a></p>`,
    ].join(''),
  };
}

/** To its author: refused, with the reason when one was given. */
export function requestRejectedEmail(
  language: string | null | undefined,
  details: { name: string; reason: string | null; url: string },
): Mail {
  const words = wordingOf(language).rejected;
  const reason = details.reason?.trim();
  return {
    subject: fill(words.subject, { name: details.name }),
    text: [
      fill(words.body, { name: details.name }),
      ...(reason ? [`${words.reason}: ${reason}`] : []),
      words.again,
      `${words.link}: ${details.url}`,
    ].join('\n\n'),
    html: [
      `<p>${fill(words.body, escaped({ name: details.name }))}</p>`,
      ...(reason ? [`<p>${words.reason}: ${escapeHtml(reason)}</p>`] : []),
      `<p>${words.again}</p>`,
      `<p><a href="${details.url}">${words.link}</a></p>`,
    ].join(''),
  };
}
