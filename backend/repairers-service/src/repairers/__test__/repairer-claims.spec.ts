import { createHash } from 'crypto';
import { RepairerClaimsService } from '../services/repairer-claims.service';
import { RepairerClaimsController } from '../repairer-claims.controller';

const sha = (token: string) => createHash('sha256').update(token).digest('hex');

describe('RepairerClaimsService', () => {
  let claims: { query: jest.Mock; save: jest.Mock; create: jest.Mock; findOne: jest.Mock; delete: jest.Mock; manager: { query: jest.Mock } };
  let repairers: { findOne: jest.Mock; delete: jest.Mock };
  let exclusions: { exclude: jest.Mock };
  let proposals: { ownerChange: jest.Mock };
  let service: RepairerClaimsService;
  const repairer = { repairer_id: 'r1', name: 'Atelier', email: ' atelier@example.org ' };

  beforeEach(() => {
    claims = {
      query: jest.fn(async () => [{ recent: false }]),
      save: jest.fn(async (row) => row),
      create: jest.fn((row) => row),
      findOne: jest.fn(async () => ({ id: 'c1', repairer_id: 'r1' })),
      delete: jest.fn(),
      manager: { query: jest.fn(async () => [{ n: 4 }]) },
    };
    repairers = { findOne: jest.fn(async () => repairer), delete: jest.fn() };
    exclusions = { exclude: jest.fn(async () => ['r9', 'r1']) };
    proposals = { ownerChange: jest.fn(async () => ({ changed: true })) };
    service = new RepairerClaimsService(claims as never, repairers as never, exclusions as never, proposals as never);
  });

  it('makes a link for the address on the page, keeping only its hash, for an hour', async () => {
    const before = Date.now();
    const { token, email, name } = await service.start('r1');
    expect({ email, name }).toEqual({ email: 'atelier@example.org', name: 'Atelier' });
    const saved = claims.save.mock.calls[0][0];
    expect(saved.token_hash).toBe(sha(token));
    expect(JSON.stringify(saved)).not.toContain(token);
    expect(saved.expires_at.getTime() - before).toBeGreaterThanOrEqual(60 * 60 * 1000 - 50);
    expect(saved.expires_at.getTime() - before).toBeLessThanOrEqual(60 * 60 * 1000 + 1000);
  });

  it('sends nothing for a page without an address, nor twice within ten minutes', async () => {
    repairers.findOne.mockResolvedValueOnce({ ...repairer, email: null });
    await expect(service.start('r1')).rejects.toThrow('REPAIRER_HAS_NO_EMAIL');
    claims.query.mockResolvedValueOnce([{ recent: true }]);
    await expect(service.start('r1')).rejects.toThrow('CLAIM_TOO_SOON');
    expect(claims.query.mock.calls[0][0]).toContain(`interval '10 minutes'`);
    expect(claims.save).not.toHaveBeenCalled();
  });

  it('forgets a link whose email did not leave', async () => {
    await service.cancel('t');
    expect(claims.delete).toHaveBeenCalledWith({ token_hash: sha('t') });
    await new RepairerClaimsController(service).cancel({ token: '' });
    expect(claims.delete).toHaveBeenCalledTimes(1);
  });

  it('opens the page with a valid link, by its hash, and refuses another', async () => {
    await expect(service.open('t')).resolves.toBe(repairer);
    expect(claims.findOne.mock.calls[0][0].where.token_hash).toBe(sha('t'));
    claims.findOne.mockResolvedValueOnce(null);
    await expect(service.open('old')).rejects.toThrow('INVALID_OR_EXPIRED_TOKEN');
    await expect(service.open('')).rejects.toThrow('INVALID_OR_EXPIRED_TOKEN');
  });

  it('removes the page and its copies for good: kept out of the imports, then deleted', async () => {
    await expect(service.remove('t')).resolves.toEqual({ removed: true, repairerId: 'r1' });
    expect(exclusions.exclude).toHaveBeenCalledWith('r1', 'owner');
    expect(repairers.delete.mock.calls).toEqual([['r9'], ['r1']]);
    expect(exclusions.exclude.mock.invocationCallOrder[0]).toBeLessThan(repairers.delete.mock.invocationCallOrder[0]);
  });

  it('keeps the page the link is for when a copy cannot be removed, to ask again', async () => {
    repairers.delete.mockRejectedValueOnce(new Error('connection lost'));
    await expect(service.remove('t')).rejects.toThrow('connection lost');
    expect(repairers.delete.mock.calls).toEqual([['r9']]);
  });

  it('sends a correction for review, and the link is spent', async () => {
    await expect(service.correct('t', { phone: '02 123' })).resolves.toEqual({ changed: true });
    expect(proposals.ownerChange).toHaveBeenCalledWith('r1', { phone: '02 123' });
    expect(claims.delete).toHaveBeenCalledWith('c1');
  });

  it('erases links a day after they ran out', async () => {
    await expect(service.retention(true)).resolves.toEqual({ expiredRepairerClaims: 4 });
    expect(claims.manager.query.mock.calls[0][0]).toBe(
      `SELECT count(*)::int AS n FROM repairer_claims WHERE expires_at < now() - interval '1 day'`,
    );
  });

  it('is reached over TCP, its refusals passed on', async () => {
    const controller = new RepairerClaimsController(service);
    await expect(controller.open({ token: 't' })).resolves.toBe(repairer);
    await expect(controller.correct({ token: 't', changes: undefined as never })).resolves.toEqual({ changed: true });
    expect(proposals.ownerChange).toHaveBeenLastCalledWith('r1', {});
    await expect(controller.remove({ token: 't' })).resolves.toEqual({ removed: true, repairerId: 'r1' });
    claims.query.mockResolvedValueOnce([{ recent: true }]);
    await expect(controller.start({ repairerId: 'r1' })).rejects.toMatchObject({ message: 'CLAIM_TOO_SOON' });
  });
});
