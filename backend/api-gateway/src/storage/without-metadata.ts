import { BadRequestException } from '@nestjs/common';
import type Sharp from 'sharp';

// The package is a function, and its types describe a default export.
const sharp: typeof Sharp = require('sharp');

// Files are rewritten in place: an open handle would serve the former one.
sharp.cache({ files: 0 });

// The type is what the sender says: only the accepted formats are ever read.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: ['VipsForeignLoadJpeg', 'VipsForeignLoadPng', 'VipsForeignLoadWebp'] });

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp)$/i;

/** The type a stored file was saved as, from the extension its type gave it. */
export const imageTypeOf = (filePath: string): string =>
  /\.png$/i.test(filePath) ? 'image/png' : /\.webp$/i.test(filePath) ? 'image/webp' : 'image/jpeg';

/**
 * An image without what the camera wrote in it: position, device, date. Turned
 * the way the camera said, since that goes too. Other files are left as they are.
 */
export async function withoutMetadata(buffer: Buffer, mimeType: string): Promise<Buffer> {
  if (!IMAGE_TYPES.has(mimeType)) return buffer;
  try {
    // By default a mere warning refuses the image: some phones write JPEGs
    // that deserve one, and that everything else displays.
    return await sharp(buffer, { failOn: 'none' })
      .rotate()
      .keepIccProfile()
      .jpeg({ quality: 90, force: false })
      .webp({ quality: 90, force: false })
      .toBuffer();
  } catch {
    throw new BadRequestException('UNREADABLE_IMAGE');
  }
}

/** Whether a stored image still carries any of it. */
export async function carriesMetadata(filePath: string): Promise<boolean> {
  if (!IMAGE_EXTENSIONS.test(filePath)) return false;
  try {
    const { exif, xmp, iptc, comments } = await sharp(filePath).metadata();
    return Boolean(exif || xmp || iptc || comments?.length);
  } catch {
    // Not an image after all: nothing to take out.
    return false;
  }
}
