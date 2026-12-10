import { transferEmail } from '../transfer-email';

describe('transferEmail', () => {
  const details = {
    from: 'Atelier <b>&</b> $& Co',
    device: 'Apple iPhone 14',
    code: 'TST-Z9XWRW',
    url: 'https://hub.example/app/tracking/transfer#t',
  };

  it.each([
    ['fr', 'vous transfère', '14 jours'],
    ['nl-BE', 'draagt', '14 dagen'],
    ['de', 'überträgt', '14 Tage'],
    ['en', 'is passing', '14 days'],
    ['es', 'is passing', '14 days'],
    [undefined, 'is passing', '14 days'],
  ])('is written in %s', (language, subject, terms) => {
    const mail = transferEmail(language, details);
    expect(mail.subject).toContain(subject);
    expect(mail.text).toContain(terms);
    expect(mail.text).toContain('Apple iPhone 14');
    expect(mail.text).toContain('TST-Z9XWRW');
    expect(mail.text).toContain(details.url);
  });

  it('never lets a name be markup, nor a replacement pattern', () => {
    const mail = transferEmail('en', { ...details, device: '<i>Phone</i>' });
    expect(mail.subject).toContain('$& Co');
    expect(mail.html).toContain('Atelier &lt;b&gt;&amp;&lt;/b&gt; $&amp; Co');
    expect(mail.html).toContain('&lt;i&gt;Phone&lt;/i&gt;');
    expect(mail.html).not.toContain('<b>&</b>');
  });

  it('says "a device" when its model is unknown', () => {
    expect(transferEmail('fr', { ...details, device: null }).text).toContain(
      'vous transfère un appareil (code TST-Z9XWRW)',
    );
  });
});
