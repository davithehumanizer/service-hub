import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as express from 'express';
import * as request from 'supertest';
import { isPrivateUploadPath, refusePrivateUploads } from '../private-uploads';

describe('isPrivateUploadPath', () => {
  it.each([
    '/private/tracking/a.pdf',
    '/private',
    '/PRIVATE/tracking/a.pdf',
    '/%70rivate/tracking/a.pdf',
    '//private/tracking/a.pdf',
    '/./private/tracking/a.pdf',
    '/identification/../private/tracking/a.pdf',
    '/private%2Ftracking%2Fa.pdf',
    '/%E0%A4%A',
  ])('refuses %s', (p) => {
    expect(isPrivateUploadPath(p)).toBe(true);
  });

  it.each(['/identification/a.jpg', '/privateer/a.jpg', '/devices/private/a.jpg', '/'])(
    'lets %s through',
    (p) => {
      expect(isPrivateUploadPath(p)).toBe(false);
    },
  );
});

/** The barrier as main.ts mounts it, in front of a real static folder. */
describe('/api/uploads with refusePrivateUploads', () => {
  let root: string;
  let app: express.Express;

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'uploads-'));
    fs.mkdirSync(path.join(root, 'private', 'tracking'), { recursive: true });
    fs.mkdirSync(path.join(root, 'identification'));
    fs.writeFileSync(path.join(root, 'private', 'tracking', 'a.pdf'), 'invoice');
    fs.writeFileSync(path.join(root, 'identification', 'b.jpg'), 'photo');
    app = express();
    app.use('/api/uploads', refusePrivateUploads, express.static(root, { index: false }));
  });

  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  it('still serves a public file', async () => {
    const res = await request(app).get('/api/uploads/identification/b.jpg');
    expect(res.status).toBe(200);
  });

  it.each([
    '/api/uploads/private/tracking/a.pdf',
    '/api/uploads/%70rivate/tracking/a.pdf',
    '/api/uploads//private/tracking/a.pdf',
    '/api/uploads/./private/tracking/a.pdf',
  ])('never serves %s', async (url) => {
    const res = await request(app).get(url);
    expect(res.status).toBe(404);
    expect(res.text).not.toContain('invoice');
  });
});
