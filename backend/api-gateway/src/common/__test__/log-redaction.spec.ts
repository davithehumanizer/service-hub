import { redactSensitive, REDACTED } from '../log-redaction';

describe('redactSensitive', () => {
  it('redacts password-like keys', () => {
    const result = redactSensitive({
      email: 'user@example.com',
      password: 'hunter2',
      newPassword: 'hunter3',
    });

    expect(result).toEqual({
      email: 'user@example.com',
      password: REDACTED,
      newPassword: REDACTED,
    });
  });

  it('redacts token, secret and authorization keys', () => {
    const result = redactSensitive({
      access_token: 'eyJhbGci',
      refreshToken: 'opaque',
      resetToken: 'abc123',
      client_secret: 's3cr3t',
      authorization: 'Bearer eyJhbGci',
      apiKey: 'k-123',
    });

    expect(Object.values(result as Record<string, unknown>)).toEqual([
      REDACTED,
      REDACTED,
      REDACTED,
      REDACTED,
      REDACTED,
      REDACTED,
    ]);
  });

  it('keeps non-string values so presence flags stay readable', () => {
    expect(redactSensitive({ recaptchaToken: true, tokenCount: 3 })).toEqual({
      recaptchaToken: true,
      tokenCount: 3,
    });
  });

  it('empties a position whatever its type, as the log index knows it as a number', () => {
    expect(
      redactSensitive({ dto: { latitude: 48.88, longitude: '2.24', lat: 1, lng: 2, radius: 10, platform: 'web' } }),
    ).toEqual({
      dto: { latitude: null, longitude: null, lat: null, lng: null, radius: 10, platform: 'web' },
    });
  });

  it('redacts nested payloads such as a login result', () => {
    const result = redactSensitive({
      access_token: 'eyJhbGci',
      user: { id: 1, email: 'a@b.c', password: '$2a$10$hash' },
    });

    expect(result).toEqual({
      access_token: REDACTED,
      user: { id: 1, email: 'a@b.c', password: REDACTED },
    });
  });

  it('redacts inside arrays', () => {
    expect(redactSensitive([{ password: 'x' }, { password: 'y' }])).toEqual([
      { password: REDACTED },
      { password: REDACTED },
    ]);
  });

  it('does not blow up on circular references', () => {
    const node: Record<string, unknown> = { password: 'x' };
    node.self = node;

    expect(redactSensitive(node)).toEqual({
      password: REDACTED,
      self: '[Circular]',
    });
  });

  it('masks what an address carries that opens an account', () => {
    const token = 'a'.repeat(64);
    for (const [given, kept] of [
      [`https://x.eu/reset-password/${token}`, 'https://x.eu/reset-password/'],
      [`GET /api/v1/users/confirm/${token} 200 - 12ms`, '/users/confirm/'],
      [`https://x.eu/app/tracking/invitation#${token}`, '/tracking/invitation#'],
      [`https://x.eu/login#access_token=${token}&refresh_token=${token}`, '/login#'],
      [`/api/auth/google/callback?code=${token}&scope=email`, '&scope=email'],
    ]) {
      const masked = redactSensitive({ originalUrl: given }) as {
        originalUrl: string;
      };
      expect(masked.originalUrl).not.toContain(token);
      expect(masked.originalUrl).toContain(kept);
      expect(masked.originalUrl).toContain(REDACTED);
      expect(redactSensitive(given)).toBe(masked.originalUrl);
      expect(
        (redactSensitive(new Error(given)) as { message: string }).message,
      ).toBe(masked.originalUrl);
    }
  });

  it("masks the visitor's position, not the rest of the search", () => {
    const url = '/api/v2/repairers?latitude=50.8466&longitude=4.3528&page=1&lat=50.8&lng=4.3';
    const masked = redactSensitive(url) as string;
    expect(masked).not.toMatch(/50\.8|4\.35?/);
    expect(masked).toBe(
      `/api/v2/repairers?latitude=${REDACTED}&longitude=${REDACTED}&page=1&lat=${REDACTED}&lng=${REDACTED}`,
    );
  });

  it('masks the edges of the map, centred on the visitor', () => {
    expect(
      redactSensitive('/api/v2/repairers?page=1&north=50.9&south=50.8&east=4.4&west=-4.3'),
    ).toBe(
      `/api/v2/repairers?page=1&north=${REDACTED}&south=${REDACTED}&east=${REDACTED}&west=${REDACTED}`,
    );
    expect(redactSensitive({ bounds: { north: 50.9, south: 50.8, east: 4.4, west: 4.3 } })).toEqual({
      bounds: { north: null, south: null, east: null, west: null },
    });
  });

  it('leaves ordinary addresses as they are', () => {
    for (const url of [
      '/api/v1/users/reset-password-request',
      '/api/v1/devices?product_code=WM-123&page=2',
      '/app/repairer/4f0c#reviews',
      '/api/v1/devices?platform=web&relatedId=3',
    ]) {
      expect(redactSensitive(url)).toBe(url);
    }
  });

  it('passes primitives through unchanged', () => {
    expect(redactSensitive('plain')).toBe('plain');
    expect(redactSensitive(42)).toBe(42);
    expect(redactSensitive(null)).toBeNull();
  });

  it('serialises errors without losing the stack', () => {
    const error = new Error('boom');
    const result = redactSensitive(error) as Record<string, unknown>;

    expect(result.name).toBe('Error');
    expect(result.message).toBe('boom');
    expect(result.stack).toContain('boom');
  });
});
