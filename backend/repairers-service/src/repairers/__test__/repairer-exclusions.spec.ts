import { createHash } from 'crypto';
import { exclusionKeys, lookupKeys, sameBusiness } from '../exclusion';
import { RepairerExclusionsService } from '../services/repairer-exclusions.service';

const sha = (key: string) => createHash('sha256').update(key).digest('hex');

describe('exclusionKeys', () => {
  it('recognises a business by its address, number, name and import, each with its place, hashed', () => {
    expect(
      exclusionKeys({
        email: ' Atelier@Example.ORG ',
        phone: '+32 (0)471 12 34 56',
        name: "L'Atelier Réparé",
        postal_code: '1050',
        source: 'OSM',
        repairer_import_id: 'be-42',
        latitude: '50.854000',
        longitude: 4.35,
      }),
    ).toEqual([
      sha('email:atelier@example.org'),
      sha('phone:471123456|1050'),
      sha('name:latelierrepare|1050'),
      sha('import:OSM|be-42|5085,435'),
    ]);
  });

  it('looks an import up around its place, and in its own source only', () => {
    const removed = { repairer_import_id: 'x', source: 'OSM', latitude: 50.8551, longitude: 4.35 };
    const excluded = (other: object) => lookupKeys(other).includes(exclusionKeys(removed)[0]);
    expect(excluded({ ...removed })).toBe(true);
    // Rounded to the next square, 200 metres away.
    expect(excluded({ ...removed, latitude: 50.8533 })).toBe(true);
    // The other shop the source gave the same id, and another source's id.
    expect(excluded({ ...removed, latitude: 51.05 })).toBe(false);
    expect(excluded({ ...removed, source: 'CSV' })).toBe(false);
    expect(excluded({ ...removed, latitude: null, longitude: null })).toBe(false);
    expect(lookupKeys({ repairer_import_id: 'x' })).toEqual([sha('import:UNKNOWN|x|-')]);
  });

  it('does not recognise a business by the phone alone', () => {
    const shop = { phone: '02 123 45 67', name: 'Chain Ixelles', postal_code: '1050' };
    const branch = { phone: '02 123 45 67', name: 'Chain Liège', postal_code: '4000' };
    expect(lookupKeys(branch).some((key) => exclusionKeys(shop).includes(key))).toBe(false);
    expect(lookupKeys({ ...shop, name: 'New name' })).toContain(sha('phone:021234567|1050'));
  });

  it('finds the same number written nationally or internationally', () => {
    const national = exclusionKeys({ phone: '0471/12.34.56', postal_code: '1050' });
    expect(national).toHaveLength(1);
    expect(national).toEqual(exclusionKeys({ phone: '+32471123456', postal_code: '1050' }));
  });

  it('tells another page of the same business, but not by the phone alone', () => {
    const shop = { email: 'a@example.org', phone: '02 123 45 67', name: 'Atelier', postal_code: '1050', source: 'OSM', repairer_import_id: 'x', latitude: '50.85', longitude: '4.35' };
    expect(sameBusiness(shop, { email: 'A@example.org ' })).toBe(true);
    expect(sameBusiness(shop, { name: 'ATELIER', postal_code: '1050 ' })).toBe(true);
    const copy = { source: 'OSM', repairer_import_id: 'x', latitude: 50.851, longitude: 4.351 };
    expect(sameBusiness(shop, copy)).toBe(true);
    expect(sameBusiness(shop, { ...copy, latitude: 51.05 })).toBe(false);
    expect(sameBusiness(shop, { ...copy, source: 'CSV' })).toBe(false);
    expect(sameBusiness(shop, { phone: '02 123 45 67', name: 'Another', postal_code: '1050' })).toBe(false);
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

  it('records every key of a removed repairer, once, and gives its copies to remove before it', async () => {
    repairers.query.mockResolvedValueOnce([
      { repairer_id: 'r2', email: 'A@example.org', name: 'Atelier', postal_code: '1050' },
      { repairer_id: 'r3', name: 'Other shop', postal_code: '1050' },
    ]);
    await expect(service.exclude('r1', 'owner')).resolves.toEqual(['r2', 'r1']);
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
