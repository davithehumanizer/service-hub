import { createHash } from 'crypto';

/** What identifies a business across imports, whichever source lists it. */
export type Identity = {
  name?: string | null;
  postal_code?: string | null;
  email?: string | null;
  phone?: string | null;
  source?: string | null;
  repairer_import_id?: string | null;
  latitude?: unknown;
  longitude?: unknown;
};

export const REPAIRER_EXCLUDED = 'REPAIRER_EXCLUDED';

/** Within about a kilometre, or both without coordinates. */
export const samePlace = (
  a: { latitude?: unknown; longitude?: unknown },
  b: { latitude?: unknown; longitude?: unknown },
): boolean => {
  if (a.latitude == null || b.latitude == null) return a.latitude == null && b.latitude == null;
  return (
    Math.abs(Number(a.latitude) - Number(b.latitude)) < 0.01 &&
    Math.abs(Number(a.longitude) - Number(b.longitude)) < 0.01
  );
};

const hash = (key: string) => createHash('sha256').update(key).digest('hex');

/** Lower case, without accents, spaces or punctuation. */
export const plain = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Its id in the import it came from: another source may use the same one. */
const importKey = (r: Identity): string | null => {
  const id = r.repairer_import_id?.trim();
  return id ? `import:${r.source ?? 'UNKNOWN'}|${id}` : null;
};

/**
 * Its square of about a kilometre and, to look one up, those around it: two
 * places `samePlace` takes for one are at most a square apart.
 */
const squares = (r: Identity, around: boolean): string[] => {
  if (r.latitude == null) return ['-'];
  const [lat, lng] = [r.latitude, r.longitude].map((degrees) => Math.round(Number(degrees) * 100));
  const steps = around ? [-1, 0, 1] : [0];
  return steps.flatMap((i) => steps.map((j) => `${lat + i},${lng + j}`));
};

/**
 * What a business is recognised by, in clear: e-mail, phone and postcode,
 * name and postcode. Never the phone alone, which branches of a chain share.
 */
const identityKeys = (r: Identity): string[] => {
  const keys: string[] = [];
  const postalCode = plain(r.postal_code ?? '');
  const email = r.email?.trim().toLowerCase();
  if (email?.includes('@')) keys.push(`email:${email}`);
  // The last nine digits: the same number with or without its country code.
  const digits = (r.phone ?? '').replace(/\D/g, '');
  if (digits.length >= 8 && postalCode) keys.push(`phone:${digits.slice(-9)}|${postalCode}`);
  const name = plain(r.name ?? '');
  if (name.length >= 4 && postalCode) keys.push(`name:${name}|${postalCode}`);
  return keys;
};

const keysOf = (r: Identity, around: boolean): string[] => {
  const imported = importKey(r);
  return [
    ...identityKeys(r),
    // With its place: some sources give two shops one id.
    ...(imported ? squares(r, around).map((square) => `${imported}|${square}`) : []),
  ].map(hash);
};

/**
 * The keys a business that asked to be removed is recognised by, hashed: the
 * list keeps no address, number or name in clear. Several, since some
 * sources make their identifier from the name and address, which change.
 */
export const exclusionKeys = (r: Identity): string[] => keysOf(r, false);

/** The keys to look for in that list before letting a business in. */
export const lookupKeys = (r: Identity): string[] => keysOf(r, true);

/**
 * Another page of the same business: same e-mail, name and postcode, or
 * import at the same place. Not the phone, even with the postcode.
 */
export const sameBusiness = (a: Identity, b: Identity): boolean => {
  const imported = importKey(a);
  if (imported && imported === importKey(b) && samePlace(a, b)) return true;
  const mine = identityKeys(a).filter((key) => !key.startsWith('phone:'));
  return identityKeys(b).some((key) => mine.includes(key));
};
