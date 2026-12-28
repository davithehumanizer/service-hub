import { BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type Sharp from 'sharp';
import { carriesMetadata, imageTypeOf, withoutMetadata } from '../without-metadata';

const sharp: typeof Sharp = require('sharp');

// Two pixels wide, one high: a turn shows in the size.
const PIXEL = { create: { width: 2, height: 1, channels: 3 as const, background: '#336699' } };
const EXIF = {
  IFD0: { Make: 'Phone', Model: 'X' },
  IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '50/1 51/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '4/1 21/1 0/1' },
};

describe('withoutMetadata', () => {
  it('takes the position and the device out of a photo, and keeps it the right way up', async () => {
    // Orientation 6: to be turned a quarter for display.
    const photo = await sharp(PIXEL).jpeg().withMetadata({ orientation: 6 }).withExif(EXIF).toBuffer();
    expect((await sharp(photo).metadata()).exif).toBeDefined();

    const stored = await withoutMetadata(photo, 'image/jpeg');
    const meta = await sharp(stored).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(meta.format).toBe('jpeg');
    expect([meta.width, meta.height]).toEqual([1, 2]);
    expect(stored.includes(Buffer.from('Phone'))).toBe(false);
  });

  it('keeps PNG and WebP in their format, without their text', async () => {
    const png = await sharp(PIXEL).png().withExif(EXIF).toBuffer();
    const pngMeta = await sharp(await withoutMetadata(png, 'image/png')).metadata();
    expect([pngMeta.format, pngMeta.exif]).toEqual(['png', undefined]);

    const webp = await sharp(PIXEL).webp().withExif(EXIF).toBuffer();
    const webpMeta = await sharp(await withoutMetadata(webp, 'image/webp')).metadata();
    expect([webpMeta.format, webpMeta.exif]).toEqual(['webp', undefined]);
  });

  it('takes a photo its phone wrote slightly wrong, or cut short', async () => {
    const photo = await sharp({ create: { ...PIXEL.create, width: 64, height: 64 } }).jpeg().withExif(EXIF).toBuffer();
    // Start of scan: the spectral selection of some phones, "Invalid SOS parameters".
    const scan = photo.indexOf(Buffer.from([0xff, 0xda]));
    const odd = Buffer.from(photo);
    odd[scan + 2 + odd.readUInt16BE(scan + 2) - 2] = 0;
    await expect(sharp(odd).toBuffer()).rejects.toThrow('SOS');
    for (const given of [odd, photo.subarray(0, photo.length - 20)]) {
      const stored = await sharp(await withoutMetadata(given, 'image/jpeg')).metadata();
      expect([stored.format, stored.width, stored.exif]).toEqual(['jpeg', 64, undefined]);
    }
  });

  it('leaves other files as they are, and refuses an image it cannot read', async () => {
    const pdf = Buffer.from('%PDF-1.4');
    await expect(withoutMetadata(pdf, 'application/pdf')).resolves.toBe(pdf);
    await expect(withoutMetadata(Buffer.from('not an image'), 'image/jpeg')).rejects.toThrow(
      new BadRequestException('UNREADABLE_IMAGE'),
    );
  });

  it('refuses another format sent under an accepted type', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="1"/>');
    const others = [svg];
    for (const format of ['gif', 'tiff', 'avif'] as const) others.push(await sharp(PIXEL).toFormat(format).toBuffer());
    for (const other of others) {
      await expect(withoutMetadata(other, 'image/jpeg')).rejects.toThrow('UNREADABLE_IMAGE');
    }
  });
});

describe('carriesMetadata', () => {
  let dir: string;
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'metadata-'))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('tells a stored image that still has some', async () => {
    const tagged = path.join(dir, 'a.jpeg');
    const clean = path.join(dir, 'b.webp');
    const broken = path.join(dir, 'c.png');
    fs.writeFileSync(tagged, await sharp(PIXEL).jpeg().withExif(EXIF).toBuffer());
    fs.writeFileSync(clean, await sharp(PIXEL).webp().toBuffer());
    fs.writeFileSync(broken, 'not an image');
    fs.writeFileSync(path.join(dir, 'd.pdf'), '%PDF-1.4');

    await expect(carriesMetadata(tagged)).resolves.toBe(true);
    await expect(carriesMetadata(clean)).resolves.toBe(false);
    await expect(carriesMetadata(broken)).resolves.toBe(false);
    await expect(carriesMetadata(path.join(dir, 'd.pdf'))).resolves.toBe(false);
  });

  it('gives back the type a stored file was saved as', () => {
    expect(['a.JPG', 'b.jpeg', 'c.png', 'd.webp'].map(imageTypeOf)).toEqual([
      'image/jpeg',
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
  });
});
