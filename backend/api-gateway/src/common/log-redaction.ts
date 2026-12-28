/**
 * Redaction of sensitive values before anything reaches a log sink.
 *
 * Logging is a two-sink pipeline here (console -> docker logs, fluentd ->
 * Elasticsearch), so redaction is applied once at the logger boundary rather
 * than at each call site: a forgotten `{ ...body }` in a controller must not be
 * able to leak a credential.
 */

/** Keys whose string values are never safe to log. */
const SENSITIVE_KEY_PATTERN =
  /(password|passwd|pwd|secret|token|authorization|api[-_]?key|credential|bearer)/i;

/** Where the visitor stands, in a search near them; the map's edges are around it. */
const POSITION_KEY_PATTERN =
  /^(lat|lng|lon|latitude|longitude|north|south|east|west)$/i;

export const REDACTED = '[REDACTED]';

/**
 * What an address may carry that opens an account, wherever it is written: the
 * token of an emailed link, in its path or after its #, and an OAuth code. Also
 * where the visitor stands, sent with a search for repairers near them.
 */
const URL_SECRETS: [RegExp, string][] = [
  [/(\/(?:confirm|reset-password)\/)[^/?#\s"']+/gi, `$1${REDACTED}`],
  [
    /([?&#](?:[\w-]{0,40}token|client_secret|password|code|state)=)[^&#\s"']+/gi,
    `$1${REDACTED}`,
  ],
  [/#[\w.~=&%+-]{16,}/g, `#${REDACTED}`],
  [
    /([?&](?:lat|lng|lon|latitude|longitude|north|south|east|west)=)[^&#\s"']+/gi,
    `$1${REDACTED}`,
  ],
];

/** Masks the secrets an address carries, in any text. */
export function redactUrls(text: string): string {
  return URL_SECRETS.reduce(
    (masked, [pattern, by]) => masked.replace(pattern, by),
    text,
  );
}

const MAX_DEPTH = 6;

/**
 * Returns a copy of `value` with every sensitive field replaced by
 * {@link REDACTED}, and the secrets of the addresses it holds masked.
 *
 * Only string values are redacted: controllers deliberately log booleans such
 * as `{ recaptchaToken: !!body.recaptchaToken }` to record presence without
 * content, and that signal is worth keeping. A position goes whatever its
 * type, and as null: Elasticsearch knows the field as a number, and would
 * refuse the whole line for a text.
 */
export function redactSensitive(value: unknown): unknown {
  return redact(value, 0, new WeakSet<object>());
}

function redact(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (typeof value === 'string') {
    return redactUrls(value);
  }

  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (depth >= MAX_DEPTH) {
    return '[Object]';
  }

  if (seen.has(value)) {
    return '[Circular]';
  }

  if (value instanceof Date) {
    return value;
  }

  if (Buffer.isBuffer(value)) {
    return `[Buffer ${value.length} bytes]`;
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactUrls(value.message),
      stack: redactUrls(value.stack ?? ''),
    };
  }

  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redact(item, depth + 1, seen));
  }

  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === 'string' && SENSITIVE_KEY_PATTERN.test(key)) {
      result[key] = REDACTED;
    } else if (POSITION_KEY_PATTERN.test(key)) {
      result[key] = null;
    } else {
      result[key] = redact(item, depth + 1, seen);
    }
  }
  return result;
}
