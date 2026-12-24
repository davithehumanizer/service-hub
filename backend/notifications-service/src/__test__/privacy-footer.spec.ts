import { withPrivacyFooter } from '../mailer/privacy-footer';

describe('withPrivacyFooter', () => {
  const saved = process.env.FRONTEND_URL;
  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://care2repair.eu';
  });
  afterAll(() => {
    process.env.FRONTEND_URL = saved;
  });

  it('links the policy under the text and the html, in the language of the email', () => {
    const mail = withPrivacyFooter({ text: 'Bonjour', html: '<p>Bonjour</p>' }, 'fr-BE');
    expect(mail.text).toBe(
      'Bonjour\n\n--\nComment nous traitons vos données: https://care2repair.eu/privacy',
    );
    expect(mail.html).toBe(
      '<p>Bonjour</p><p style="margin-top:24px;font-size:12px"><a href="https://care2repair.eu/privacy" style="color:#6b7280">Comment nous traitons vos données</a></p>',
    );
  });

  it('falls back to English, and adds no part the email did not have', () => {
    const mail = withPrivacyFooter({ html: '<p>Hi</p>' }, undefined);
    expect(mail.text).toBeUndefined();
    expect(mail.html).toContain('>How we handle your data</a>');
  });
});
