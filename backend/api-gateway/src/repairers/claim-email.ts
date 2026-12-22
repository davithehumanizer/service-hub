type Wording = { subject: string; body: (name: string) => string; link: string };

const WORDING: Record<string, Wording> = {
  en: {
    subject: 'Correct or remove your page on the Service Hub',
    body: (name) =>
      `Someone asked, from the repairers directory of the Service Hub, to correct or remove the page "${name}", which gives this address. If it was you, follow this link within one hour: you can correct the page or remove it. If not, ignore this email: nothing changes.`,
    link: 'Correct or remove the page',
  },
  fr: {
    subject: 'Corriger ou retirer votre fiche sur le Service Hub',
    body: (name) =>
      `Quelqu’un a demandé, depuis l’annuaire des réparateurs du Service Hub, à corriger ou retirer la fiche « ${name} », qui indique cette adresse. Si c’est vous, suivez ce lien dans l’heure : vous pourrez corriger la fiche ou la retirer. Sinon, ignorez cet e-mail : rien ne change.`,
    link: 'Corriger ou retirer la fiche',
  },
  nl: {
    subject: 'Uw vermelding op de Service Hub verbeteren of verwijderen',
    body: (name) =>
      `Iemand heeft via de herstellersgids van de Service Hub gevraagd om de vermelding "${name}", waarop dit adres staat, te verbeteren of te verwijderen. Was u dat, volg dan binnen het uur deze link: u kunt de vermelding verbeteren of verwijderen. Zo niet, negeer deze e-mail: er verandert niets.`,
    link: 'Vermelding verbeteren of verwijderen',
  },
  de: {
    subject: 'Ihren Eintrag im Service Hub korrigieren oder entfernen',
    body: (name) =>
      `Jemand hat im Reparaturverzeichnis des Service Hub darum gebeten, den Eintrag „${name}“, auf dem diese Adresse steht, zu korrigieren oder zu entfernen. Wenn Sie das waren, folgen Sie diesem Link innerhalb einer Stunde: Sie können den Eintrag korrigieren oder entfernen. Wenn nicht, ignorieren Sie diese E-Mail: Es ändert sich nichts.`,
    link: 'Eintrag korrigieren oder entfernen',
  },
};

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The link "this is my business" sends to the address on a repairer's page. */
export function claimEmail(
  language: string | null | undefined,
  name: string,
  url: string,
): { subject: string; text: string; html: string } {
  const words = WORDING[language ?? ''] ?? WORDING.en;
  return {
    subject: words.subject,
    text: `${words.body(name)}\n\n${words.link}: ${url}`,
    // The name comes from an import: as text, never as markup.
    html: `<p>${escape(words.body(name))}</p><p><a href="${url}">${words.link}</a></p>`,
  };
}
