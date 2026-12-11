import * as path from 'path';
import type { RequestHandler } from 'express';

/**
 * The folder whose files are served only after a rights check, never by
 * `/api/uploads` (docs/device-tracking.md §6.10).
 */
export const PRIVATE_FOLDER = 'private';

/**
 * Whether a path under `/api/uploads` reaches the private folder, once
 * decoded and normalized as `express.static` does: "%70rivate", "//private"
 * and "./private" do.
 */
export function isPrivateUploadPath(requestPath: string): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch {
    return true;
  }
  const first = path.posix
    .normalize('/' + decoded.replace(/\\/g, '/'))
    .split('/')[1];
  return first.toLowerCase() === PRIVATE_FOLDER;
}

/** Goes before `express.static`: its only barrier, and a silent one if lost. */
export const refusePrivateUploads: RequestHandler = (req, res, next) => {
  if (isPrivateUploadPath(req.path)) {
    res.sendStatus(404);
    return;
  }
  next();
};
