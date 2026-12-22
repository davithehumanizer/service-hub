import { HttpException } from '@nestjs/common';
import { of, throwError } from 'rxjs';
import { RepairerClaimsController } from '../repairer-claims.controller';
import { claimEmail } from '../claim-email';

describe('RepairerClaimsController', () => {
  let repairers: { send: jest.Mock };
  let notifications: { send: jest.Mock };
  let journal: { record: jest.Mock };
  let controller: RepairerClaimsController;

  const frontend = process.env.FRONTEND_URL;
  afterAll(() => {
    process.env.FRONTEND_URL = frontend;
  });

  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://care2repair.eu';
    repairers = { send: jest.fn(() => of({ token: 'secret', email: 'atelier@example.org', name: 'Atelier' })) };
    notifications = { send: jest.fn(() => of({ success: true })) };
    journal = { record: jest.fn() };
    controller = new RepairerClaimsController(repairers as never, notifications as never, journal as never);
  });

  const statusOf = async (work: Promise<unknown>) => {
    const error: any = await work.catch((e) => e);
    expect(error).toBeInstanceOf(HttpException);
    return [error.getStatus(), error.message];
  };

  it('sends the link to the address on the page, the token after #', async () => {
    await expect(controller.start({ repairerId: 'r1', language: 'fr' })).resolves.toEqual({ sent: true });
    expect(repairers.send).toHaveBeenCalledWith({ cmd: 'repairer_claim_start' }, { repairerId: 'r1' });
    const [, mail] = notifications.send.mock.calls[0];
    expect(mail.to).toBe('atelier@example.org');
    expect(mail.language).toBe('fr');
    expect(mail.subject).toBe('Corriger ou retirer votre fiche sur le Service Hub');
    expect(mail.text).toContain('https://care2repair.eu/repairer-claim#secret');
    // The visitor learns nothing of the address.
    expect(JSON.stringify(await controller.start({ repairerId: 'r1' }))).not.toContain('@');
  });

  it('says so when the email could not leave', async () => {
    notifications.send.mockReturnValueOnce(of({ success: false }));
    await expect(statusOf(controller.start({ repairerId: 'r1' }))).resolves.toEqual([503, 'EMAIL_NOT_SENT']);
    notifications.send.mockReturnValueOnce(throwError(() => new Error('down')));
    await expect(statusOf(controller.start({ repairerId: 'r1' }))).resolves.toEqual([503, 'EMAIL_NOT_SENT']);
    // The link that did not leave is forgotten, even if that fails too.
    expect(repairers.send).toHaveBeenCalledWith({ cmd: 'repairer_claim_cancel' }, { token: 'secret' });
    repairers.send
      .mockReturnValueOnce(of({ token: 'secret', email: 'atelier@example.org', name: 'Atelier' }))
      .mockReturnValueOnce(throwError(() => new Error('down')));
    notifications.send.mockReturnValueOnce(of({ success: false }));
    await expect(statusOf(controller.start({ repairerId: 'r1' }))).resolves.toEqual([503, 'EMAIL_NOT_SENT']);
  });

  it('passes the refusals on with their status', async () => {
    for (const [message, status] of [
      ['REPAIRER_HAS_NO_EMAIL', 400],
      ['CLAIM_TOO_SOON', 429],
      ['Repairer with id r1 not found', 404],
      ['INVALID_OR_EXPIRED_TOKEN', 400],
      ['boom', 500],
    ] as const) {
      repairers.send.mockReturnValueOnce(throwError(() => new Error(message)));
      await expect(statusOf(controller.start({ repairerId: 'r1' }))).resolves.toEqual([status, message]);
    }
    repairers.send.mockReturnValueOnce(throwError(() => ({})));
    await expect(statusOf(controller.open({ token: 't' }))).resolves.toEqual([500, 'Failed']);
    expect(notifications.send).not.toHaveBeenCalled();
  });

  it('opens, removes and corrects through the link', async () => {
    repairers.send.mockReturnValue(of({ ok: true }));
    await controller.open({ token: 't' });
    repairers.send.mockReturnValueOnce(of({ removed: true, repairerId: 'r1' }));
    // The page id stays here: the visitor only learns it is gone.
    await expect(controller.remove({ token: 't' })).resolves.toEqual({ removed: true });
    expect(journal.record).toHaveBeenCalledWith({ repairer: 'r1' });
    await controller.correct({ token: 't', changes: { phone: '02 123' } });
    expect(repairers.send.mock.calls).toEqual([
      [{ cmd: 'repairer_claim_open' }, { token: 't' }],
      [{ cmd: 'repairer_claim_remove' }, { token: 't' }],
      [{ cmd: 'repairer_claim_correct' }, { token: 't', changes: { phone: '02 123' } }],
    ]);
  });

  it('links to the local front without a configured address', async () => {
    delete process.env.FRONTEND_URL;
    await controller.start({ repairerId: 'r1' });
    expect(notifications.send.mock.calls[0][1].text).toContain('http://localhost:3010/repairer-claim#secret');
  });
});

describe('claimEmail', () => {
  it('writes in the language asked, English otherwise, the name as text', () => {
    const mail = claimEmail('xx', '<b>Fix & Co</b>', 'https://x/#t');
    expect(mail.subject).toBe('Correct or remove your page on the Service Hub');
    expect(mail.html).toContain('&#60;b&#62;Fix &#38; Co&#60;/b&#62;');
    expect(mail.html).not.toContain('<b>');
    expect(mail.text).toContain('"<b>Fix & Co</b>"');
    for (const language of ['nl', 'de', null]) {
      expect(claimEmail(language, 'A', 'u').html).toContain('<a href="u">');
    }
  });
});
