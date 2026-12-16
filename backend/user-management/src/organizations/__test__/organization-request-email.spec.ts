import {
  organizationRequestEmail,
  requestApprovedEmail,
  requestRejectedEmail,
} from '../organization-request-email';

describe('organization request e-mails', () => {
  const request = {
    name: 'Atelier <b>&</b> $& Co',
    code: 'ABC',
    type: 'reuse_shop' as const,
    city: 'Lille',
    website: null,
    vatNumber: 'FR123',
    message: '<script>x</script>',
    requester: 'Léa',
    url: 'https://hub.example/app/admin/organizations?request=r',
  };

  it.each([
    ['fr', "Demande d'organisation", 'Ressourcerie'],
    ['nl-BE', 'Aanvraag voor een organisatie', 'Kringwinkel'],
    ['de', 'Antrag auf eine Organisation', 'Gebrauchtwarenkaufhaus'],
    ['en', 'Organization request', 'Reuse shop'],
    [undefined, 'Organization request', 'Reuse shop'],
  ])('asks the administrator in %s', (language, subject, type) => {
    const mail = organizationRequestEmail(language, request);
    expect(mail.subject.startsWith(subject)).toBe(true);
    expect(mail.text).toContain(type);
    expect(mail.text).toContain(request.url);
  });

  it('leaves out what was not given, and never lets a field be markup', () => {
    const mail = organizationRequestEmail('en', request);
    expect(mail.text).not.toContain('Website');
    expect(mail.text).toContain('VAT number: FR123');
    expect(mail.subject).toContain('$& Co');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).not.toContain('<b>&</b>');
  });

  it('tells its author the organization is ready, with its code', () => {
    const mail = requestApprovedEmail('fr', { name: 'Atelier', code: 'ATL', url: 'https://hub.example/app/tracking' });
    expect(mail.subject).toBe('Atelier est prête sur le Service Hub');
    expect(mail.text).toContain('Atelier (ATL)');
    expect(mail.html).toContain('<strong>ATL</strong>');
  });

  it('tells its author why it was refused, when a reason is given', () => {
    const url = 'https://hub.example/app/tracking/organization';
    const withReason = requestRejectedEmail('de', { name: 'Atelier', reason: ' <i>No</i> ', url });
    expect(withReason.text).toContain('Angegebener Grund: <i>No</i>');
    expect(withReason.html).toContain('&lt;i&gt;No&lt;/i&gt;');
    const without = requestRejectedEmail('en', { name: 'Atelier', reason: null, url });
    expect(without.text).not.toContain('Reason given');
    expect(without.text).toContain('You can send a new request.');
  });
});
