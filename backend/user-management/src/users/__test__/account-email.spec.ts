import { accountEmail } from '../account-email';

describe('accountEmail', () => {
  const url = 'https://hub.example/delete-account#t';

  it('writes in the language given, with its link', () => {
    const mail = accountEmail('deletion', 'fr', url);
    expect(mail.subject).toBe('Confirmez la suppression de votre compte');
    expect(mail.text).toContain(`Supprimer mon compte: ${url}`);
    expect(mail.html).toContain(`<a href="${url}">Supprimer mon compte</a>`);
  });

  it('falls back on English, and has no link when there is none', () => {
    const mail = accountEmail('emailChanged', 'es');
    expect(mail.subject).toBe('The email address of your account has changed');
    expect(mail.html).not.toContain('<a ');
    expect(accountEmail('emailChange', null, url).text).toContain('Confirm this address');
  });
});
