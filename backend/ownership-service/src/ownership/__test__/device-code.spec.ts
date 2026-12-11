import {
  CODE_INDEX,
  newCode,
  normalizeCode,
  saveWithNewCode,
} from '../device-code';

describe('device codes', () => {
  it('draws six characters of Crockford base 32 after the prefix', () => {
    for (let i = 0; i < 200; i++) {
      expect(newCode()).toMatch(/^SH-[0-9A-HJKMNP-TV-Z]{6}$/);
    }
    expect(newCode('VITES')).toMatch(/^VITES-/);
  });

  it('reads a code typed any way', () => {
    expect(normalizeCode('sh-7k3f9q')).toBe('SH-7K3F9Q');
    expect(normalizeCode('SH7K3F9Q')).toBe('SH-7K3F9Q');
    expect(normalizeCode(' sh 7k3 f9q ')).toBe('SH-7K3F9Q');
    // O for 0, I or L for 1, in the random part only.
    expect(normalizeCode('SH-7KOF9L')).toBe('SH-7K0F91');
    expect(normalizeCode('VITES-7K3F9I')).toBe('VITES-7K3F91');
  });

  it('refuses what cannot be a code', () => {
    expect(normalizeCode('iphone')).toBeNull();
    expect(normalizeCode('SH-7K3F9U')).toBeNull();
    expect(normalizeCode('S-7K3F9Q')).toBeNull();
    expect(normalizeCode('')).toBeNull();
  });

  it('draws again on a clash of codes, and only then', async () => {
    const clash = Object.assign(new Error('duplicate key'), {
      constraint: CODE_INDEX,
    });
    const repo = {
      create: jest.fn((row) => row),
      save: jest
        .fn()
        .mockRejectedValueOnce(clash)
        .mockImplementationOnce(async (row) => row),
    };
    const saved = await saveWithNewCode(repo as never, { userId: 1 });
    expect(repo.save).toHaveBeenCalledTimes(2);
    expect(saved.code).toMatch(/^SH-/);

    const other = new Error('connection reset');
    repo.save.mockReset().mockRejectedValue(other);
    await expect(saveWithNewCode(repo as never, { userId: 1 })).rejects.toBe(
      other,
    );
    expect(repo.save).toHaveBeenCalledTimes(1);
  });

  it('gives up after five clashes', async () => {
    const clash = Object.assign(new Error('duplicate key'), {
      constraint: CODE_INDEX,
    });
    const repo = {
      create: jest.fn((row) => row),
      save: jest.fn().mockRejectedValue(clash),
    };
    await expect(saveWithNewCode(repo as never, {})).rejects.toBe(clash);
    expect(repo.save).toHaveBeenCalledTimes(5);
  });
});
