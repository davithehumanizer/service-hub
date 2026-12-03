import { randomInt } from 'crypto';
import { Repository } from 'typeorm';
import { Ownership } from './ownership.entity';

// Crockford's base 32: no I, L, O or U, so 0 and O, or 1, I and L, are
// never told apart by eye.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const SUFFIX = /^[0-9A-HJKMNP-TV-Z]{6}$/;

/** A device of a person, not of an organization. */
export const PERSONAL_PREFIX = 'SH';

/** The index the code is unique on, named in the migration. */
export const CODE_INDEX = 'IDX_ownerships_code';

export const newCode = (prefix: string = PERSONAL_PREFIX): string => {
  let suffix = '';
  for (let i = 0; i < 6; i++) suffix += ALPHABET[randomInt(ALPHABET.length)];
  return `${prefix}-${suffix}`;
};

/**
 * The code someone typed, as stored: any case, with or without the dash,
 * O read as 0 and I or L as 1 in the random part only, since a prefix may
 * hold them. Null when it cannot be a code.
 */
export const normalizeCode = (input: string): string | null => {
  const compact = input.toUpperCase().replace(/[\s-]/g, '');
  const prefix = compact.slice(0, -6);
  const suffix = compact
    .slice(-6)
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (!/^[A-Z0-9]{2,6}$/.test(prefix) || !SUFFIX.test(suffix)) return null;
  return `${prefix}-${suffix}`;
};

/**
 * Saves a new device with a code of its own. A clash on the unique index
 * draws again, up to five times: at a billion codes per prefix, a fifth
 * clash means something else is wrong.
 */
export const saveWithNewCode = async (
  ownerships: Repository<Ownership>,
  row: Partial<Ownership>,
  prefix?: string,
): Promise<Ownership> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await ownerships.save(
        ownerships.create({ ...row, code: newCode(prefix) }),
      );
    } catch (error) {
      const clash = (error as { constraint?: string }).constraint === CODE_INDEX;
      if (!clash || attempt === 5) throw error;
    }
  }
};
