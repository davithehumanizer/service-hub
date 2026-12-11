import { invitationEmail } from '../invitation-email';

describe('invitationEmail', () => {
  const details = {
    organization: 'Atelier <b>&</b> $& Co',
    role: 'manager' as const,
    url: 'https://hub.example/app/tracking/invitation#t',
  };

  it.each([
    ['fr', 'Rejoignez', 'responsable'],
    ['nl-BE', 'Word lid', 'beheerder'],
    ['de', 'Treten Sie', 'Verantwortliche Person'],
    ['en', 'Join', 'a manager'],
    ['es', 'Join', 'a manager'],
    [undefined, 'Join', 'a manager'],
  ])('is written in %s', (language, subject, role) => {
    const mail = invitationEmail(language, details);
    expect(mail.subject.startsWith(subject)).toBe(true);
    expect(mail.text).toContain(role);
    expect(mail.text).toContain(details.url);
  });

  it('never lets the name be markup, nor a replacement pattern', () => {
    const mail = invitationEmail('en', details);
    expect(mail.subject).toContain('$& Co');
    expect(mail.html).toContain('Atelier &lt;b&gt;&amp;&lt;/b&gt; $&amp; Co');
    expect(mail.html).not.toContain('<b>&</b>');
  });

  it('names the role of a member', () => {
    expect(invitationEmail('fr', { ...details, role: 'member' }).text).toContain(
      'en tant que membre',
    );
  });
});
