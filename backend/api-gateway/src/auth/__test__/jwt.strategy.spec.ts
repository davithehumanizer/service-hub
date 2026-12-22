/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from '../jwt.strategy';
import { ExtractJwt } from 'passport-jwt';

describe('JwtStrategy', () => {
  const mockFromAuthHeader = jest.fn();
  const sessions = { accepts: jest.fn(async () => true) };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JWT_SECRET = 'test-secret';

    jest
      .spyOn(ExtractJwt, 'fromAuthHeaderAsBearerToken')
      .mockReturnValue(mockFromAuthHeader);
  });

  it('should call ExtractJwt.fromAuthHeaderAsBearerToken and use process.env.JWT_SECRET', () => {
    new JwtStrategy(sessions as never);

    // Vérifie que la méthode statique a bien été appelée
    expect(ExtractJwt.fromAuthHeaderAsBearerToken).toHaveBeenCalled();
  });

  it('should validate and return payload data', async () => {
    const strategy = new JwtStrategy(sessions as never);
    const payload = { id: 'abc123', email: 'test@test.com', role: 'admin', iat: 1700000000 };

    const result = await strategy.validate(payload);

    expect(result).toEqual({
      id: 'abc123',
      email: 'test@test.com',
      role: 'admin',
    });
    expect(sessions.accepts).toHaveBeenCalledWith('abc123', 1700000000);
  });

  it('refuses the token of a deleted account, or one issued before its sessions ended', async () => {
    sessions.accepts.mockResolvedValueOnce(false);
    const strategy = new JwtStrategy(sessions as never);
    await expect(strategy.validate({ id: 7, email: 'a@b.c', iat: 1 })).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
