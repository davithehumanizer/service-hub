import { createHash } from 'crypto';
import { exclusionKeys, sameBusiness } from '../exclusion';
import { RepairerExclusionsService } from '../services/repairer-exclusions.service';

const sha = (key: string) => createHash('sha256').update(key).digest('hex');

describe('exclusionKeys', () => {
  it('recognises a business by its address, number, name and place, and import id, hashed', () => {
    expect(
      exclusionKeys({
        email: ' Atelier@Example.ORG ',
        phone: '+32 (0)471 12 34 56',
        name: "L'Atelier Réparé",
        postal_code: '1050',
        repairer_import_id: 'be-42',
      }),
    ).toEqual([
      sha('email:atelier@example.org'),
      sha('phone:471123456'),
      sha('name:latelierrepare|1050'),
      sha('import:be-42'),
    ]);
  });

  it('finds the same number written nationally or internationally', () => {
    expect(exclusionKeys({ phone: '0471/12.34.56' })).toEqual(exclusionKeys({ phone: '+32471123456' }));
  });

  it('tells another page of the same business, but not by the phone alone', () => {
    const shop = { email: 'a@example.org', phone: '02 123 45 67', name: 'Atelier', postal_code: '1050', repairer_import_id: 'x' };
    expect(sameBusiness(shop, { email: 'A@example.org ' })).toBe(true);
    expect(sameBusiness(shop, { name: 'ATELIER', postal_code: '1050 ' })).toBe(true);
    expect(sameBusiness(shop, { repairer_import_id: 'x' })).toBe(true);
    expect(sameBusiness(shop, { phone: '+32 2 123 45 67', name: 'Atelier', postal_code: '1000' })).toBe(false);
    expect(sameBusiness({ phone: '02 123 45 67' }, { phone: '02 123 45 67' })).toBe(false);
  });

  it('skips what is too short or missing to identify anyone', () => {
    expect(exclusionKeys({ email: 'none', phone: '112', name: 'Bob', postal_code: '1000' })).toEqual([]);
    expect(exclusionKeys({ name: 'Atelier', postal_code: null })).toEqual([]);
    expect(exclusionKeys({})).toEqual([]);
  });
});

describe('RepairerExclusionsService', () => {
  const execute = jest.fn();
  const builder = { insert: () => builder, values: jest.fn(() => builder), orIgnore: () => builder, execute };
  let exclusions: { count: jest.Mock; createQueryBuilder: () => typeof builder };
  let repairers: { findOne: jest.Mock; query: jest.Mock };
  let service: RepairerExclusionsService;

  beforeEach(() => {
    jest.clearAllMocks();
    exclusions = { count: jest.fn(async () => 0), createQueryBuilder: () => builder };
    repairers = {
      findOne: jest.fn(async () => ({ repairer_id: 'r1', email: 'a@example.org', name: 'Atelier', postal_code: '1050' })),
      query: jest.fn(async () => []),
    };
    service = new RepairerExclusionsService(exclusions as never, repairers as never);
  });

  it('lets through a business nobody removed, and refuses one that was', async () => {
    await expect(service.assertAllowed({ email: 'a@example.org' })).resolves.toBeUndefined();
    exclusions.count.mockResolvedValueOnce(1);
    await expect(service.assertAllowed({ email: 'a@example.org' })).rejects.toThrow('REPAIRER_EXCLUDED');
    // Nothing to look for: not excluded, and no query.
    exclusions.count.mockClear();
    await expect(service.isExcluded({})).resolves.toBe(false);
    expect(exclusions.count).not.toHaveBeenCalled();
  });

  it('records every key of a removed repairer, once, and gives its copies to remove', async () => {
    repairers.query.mockResolvedValueOnce([
      { repairer_id: 'r2', email: 'A@example.org', name: 'Atelier', postal_code: '1050' },
      { repairer_id: 'r3', name: 'Other shop', postal_code: '1050' },
    ]);
    await expect(service.exclude('r1', 'owner')).resolves.toEqual(['r1', 'r2']);
    expect(repairers.query.mock.calls[0][1]).toEqual(['r1', 'a@example.org', null, '1050']);
    expect(repairers.findOne).toHaveBeenCalledWith({ where: { repairer_id: 'r1' } });
    expect(builder.values).toHaveBeenCalledWith([
      { hash: sha('email:a@example.org'), reason: 'owner' },
      { hash: sha('name:atelier|1050'), reason: 'owner' },
    ]);
    expect(execute).toHaveBeenCalled();
  });

  it('records nothing for a repairer with nothing to recognise it by, and refuses an unknown one', async () => {
    repairers.findOne.mockResolvedValueOnce({ repairer_id: 'r2', name: 'Bob' });
    await expect(service.exclude('r2', 'admin')).resolves.toEqual(['r2']);
    expect(execute).not.toHaveBeenCalled();
    expect(repairers.query.mock.calls[0][1]).toEqual(['r2', null, null, null]);
    repairers.findOne.mockResolvedValueOnce(null);
    await expect(service.exclude('r3', 'admin')).rejects.toThrow('not found');
  });
});
