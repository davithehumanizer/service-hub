import { HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';

export type User = { user?: { id?: number; sub?: string } };

export const NOT_SIGNED_IN =
  'Not signed in (a guest, or an OAuth2 client acting for itself, has no devices), or without `tracking.use`.';

/**
 * The signed-in user: `sub` from OAuth2, `id` from the site's own tokens;
 * reading one alone would take every user of the other kind for a guest.
 */
export const userOf = (req: User): number => {
  const id = Number(req.user?.sub ?? req.user?.id);
  if (!Number.isInteger(id)) {
    throw new HttpException(
      'Tracked devices belong to a signed-in user',
      HttpStatus.FORBIDDEN,
    );
  }
  return id;
};

/** A service's answer, or its failure as the HTTP error it means. */
export const callService = async <T>(
  logger: Logger,
  client: ClientProxy,
  cmd: string,
  payload: object,
): Promise<T> => {
  try {
    return await firstValueFrom(client.send<T>({ cmd }, payload));
  } catch (error) {
    const message: string = error?.message || `${cmd} failed`;
    logger.error(`${cmd} failed: ${message}`);
    throw new HttpException(
      message,
      typeof error?.status === 'number'
        ? error.status
        : /not found/i.test(message)
          ? HttpStatus.NOT_FOUND
          : HttpStatus.INTERNAL_SERVER_ERROR,
    );
  }
};
