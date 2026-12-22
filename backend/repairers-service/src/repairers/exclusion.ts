import { createHash } from 'crypto';

/** What identifies a business across imports, whichever source lists it. */
export type Identity = {
  name?: string | null;
  postal_code?: string | null;
  email?: string | null;
  phone?: string | null;
  repairer_import_id?: string | null;
};

export const REPAIRER_EXCLUDED = 'REPAIRER_EXCLUDED';

const hash = (key: string) => createHash('sha256').update(key).digest('hex');

/** Lower case, without accents, spaces or punctuation. */
export const plain = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** What a business is recognised by, in clear: e-mail, phone, name and place, import id. */
export const identityKeys = (r: Identity): string[] => {
  const keys: string[] = [];
  const email = r.email?.trim().toLowerCase();
  if (email?.includes('@')) keys.push(`email:${email}`);
  // The last nine digits: the same number with or without its country code.
  const digits = (r.phone ?? '').replace(/\D/g, '');
  if (digits.length >= 8) keys.push(`phone:${digits.slice(-9)}`);
  const name = plain(r.name ?? '');
  const postalCode = plain(r.postal_code ?? '');
  if (name.length >= 4 && postalCode) keys.push(`name:${name}|${postalCode}`);
  const importId = r.repairer_import_id?.trim();
  if (importId) keys.push(`import:${importId}`);
  return keys;
};

/**
 * The keys a business that asked to be removed is recognised by, hashed: the
 * list keeps no address, number or name in clear. Several, since some
 * sources make their identifier from the name and address, which change.
 */
export const exclusionKeys = (r: Identity): string[] => identityKeys(r).map(hash);

/**
 * Another page of the same business: same e-mail, name and place, or import
 * id. Not the phone alone, which branches of a chain may share.
 */
export const sameBusiness = (a: Identity, b: Identity): boolean => {
  const mine = identityKeys(a).filter((key) => !key.startsWith('phone:'));
  return identityKeys(b).some((key) => mine.includes(key));
};
