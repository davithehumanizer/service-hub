/** The emails a user's own account changes send. */
export type AccountEmail = 'emailChange' | 'emailChanged' | 'deletion' | 'inactivity';

type Wording = { subject: string; body: string; link?: string };

const WORDING: Record<string, Record<AccountEmail, Wording>> = {
  en: {
    emailChange: {
      subject: 'Confirm your new email address',
      body: 'Your Service Hub account will use this address once you confirm it. The link works for one hour.',
      link: 'Confirm this address',
    },
    emailChanged: {
      subject: 'The email address of your account has changed',
      body: 'Your Service Hub account no longer uses this address. If you did not ask for it, write to privacy@care2repair.eu.',
    },
    deletion: {
      subject: 'Confirm the deletion of your account',
      body: 'Follow this link to delete your Service Hub account. It works for one hour. If you did not ask for it, ignore this email: nothing will be deleted.',
      link: 'Delete my account',
    },
    inactivity: {
      subject: 'Your Service Hub account will be deleted in 30 days',
      body: 'Your Service Hub account has not been used for almost two years. Unless you sign in, it will be deleted in 30 days, with your personal devices and your repair journeys. To keep it, simply sign in.',
      link: 'Sign in',
    },
  },
  fr: {
    emailChange: {
      subject: 'Confirmez votre nouvelle adresse e-mail',
      body: 'Votre compte Service Hub utilisera cette adresse dès que vous l’aurez confirmée. Le lien fonctionne une heure.',
      link: 'Confirmer cette adresse',
    },
    emailChanged: {
      subject: 'L’adresse e-mail de votre compte a changé',
      body: 'Votre compte Service Hub n’utilise plus cette adresse. Si vous ne l’avez pas demandé, écrivez à privacy@care2repair.eu.',
    },
    deletion: {
      subject: 'Confirmez la suppression de votre compte',
      body: 'Suivez ce lien pour supprimer votre compte Service Hub. Il fonctionne une heure. Si vous n’avez rien demandé, ignorez cet e-mail : rien ne sera supprimé.',
      link: 'Supprimer mon compte',
    },
    inactivity: {
      subject: 'Votre compte Service Hub sera supprimé dans 30 jours',
      body: 'Votre compte Service Hub n’a pas servi depuis presque deux ans. Sans connexion de votre part, il sera supprimé dans 30 jours, avec vos appareils personnels et vos parcours de réparation. Pour le garder, il suffit de vous connecter.',
      link: 'Me connecter',
    },
  },
  nl: {
    emailChange: {
      subject: 'Bevestig uw nieuwe e-mailadres',
      body: 'Uw Service Hub-account gebruikt dit adres zodra u het bevestigt. De link werkt één uur.',
      link: 'Dit adres bevestigen',
    },
    emailChanged: {
      subject: 'Het e-mailadres van uw account is gewijzigd',
      body: 'Uw Service Hub-account gebruikt dit adres niet meer. Hebt u dit niet gevraagd, schrijf dan naar privacy@care2repair.eu.',
    },
    deletion: {
      subject: 'Bevestig het verwijderen van uw account',
      body: 'Volg deze link om uw Service Hub-account te verwijderen. Hij werkt één uur. Hebt u niets gevraagd, negeer dan deze e-mail: er wordt niets verwijderd.',
      link: 'Mijn account verwijderen',
    },
    inactivity: {
      subject: 'Uw Service Hub-account wordt over 30 dagen verwijderd',
      body: 'Uw Service Hub-account is al bijna twee jaar niet gebruikt. Als u zich niet aanmeldt, wordt het over 30 dagen verwijderd, met uw persoonlijke apparaten en uw reparatietrajecten. Om het te houden, hoeft u zich alleen aan te melden.',
      link: 'Aanmelden',
    },
  },
  de: {
    emailChange: {
      subject: 'Bestätigen Sie Ihre neue E-Mail-Adresse',
      body: 'Ihr Service-Hub-Konto verwendet diese Adresse, sobald Sie sie bestätigen. Der Link gilt eine Stunde.',
      link: 'Diese Adresse bestätigen',
    },
    emailChanged: {
      subject: 'Die E-Mail-Adresse Ihres Kontos wurde geändert',
      body: 'Ihr Service-Hub-Konto verwendet diese Adresse nicht mehr. Wenn Sie das nicht veranlasst haben, schreiben Sie an privacy@care2repair.eu.',
    },
    deletion: {
      subject: 'Bestätigen Sie die Löschung Ihres Kontos',
      body: 'Folgen Sie diesem Link, um Ihr Service-Hub-Konto zu löschen. Er gilt eine Stunde. Wenn Sie nichts angefordert haben, ignorieren Sie diese E-Mail: Es wird nichts gelöscht.',
      link: 'Mein Konto löschen',
    },
    inactivity: {
      subject: 'Ihr Service-Hub-Konto wird in 30 Tagen gelöscht',
      body: 'Ihr Service-Hub-Konto wurde seit fast zwei Jahren nicht genutzt. Wenn Sie sich nicht anmelden, wird es in 30 Tagen gelöscht, mit Ihren persönlichen Geräten und Ihren Reparaturverläufen. Um es zu behalten, melden Sie sich einfach an.',
      link: 'Anmelden',
    },
  },
};

/** The email, in the language given or in English, with its link if any. */
export function accountEmail(
  kind: AccountEmail,
  language: string | null | undefined,
  url?: string,
): { subject: string; text: string; html: string } {
  const words = (WORDING[language ?? ''] ?? WORDING.en)[kind];
  const link = words.link && url;
  return {
    subject: words.subject,
    text: link ? `${words.body}\n\n${words.link}: ${url}` : words.body,
    html: link
      ? `<p>${words.body}</p><p><a href="${url}">${words.link}</a></p>`
      : `<p>${words.body}</p>`,
  };
}
