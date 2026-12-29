import express from 'express';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { createPublicUploadsRouter } from './public-uploads.middleware';

describe('createPublicUploadsRouter', () => {
  let root: string;
  let server: Server;
  let base: string;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'cardon-uploads-'));
    for (const folder of ['banners', 'support', 'kyc', 'investigations', 'other']) {
      mkdirSync(join(root, folder));
      writeFileSync(join(root, folder, 'file.txt'), folder);
    }
    const app = express();
    app.use('/uploads', createPublicUploadsRouter(root));
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/uploads`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(root, { recursive: true, force: true });
  });

  it('serves public CMS media', async () => {
    const res = await fetch(`${base}/banners/file.txt`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('banners');
  });

  it.each(['support', 'kyc', 'investigations'])('blocks private folder %s', async (folder) => {
    const res = await fetch(`${base}/${folder}/file.txt`);
    expect(res.status).toBe(401);
    expect((await res.json()).success).toBe(false);
  });

  it('does not serve folders outside the public allowlist', async () => {
    const res = await fetch(`${base}/other/file.txt`);
    expect(res.status).toBe(404);
  });
});
