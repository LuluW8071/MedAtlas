import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';

import express from 'express';

import { mutableEnv } from './helper/mutable_env.js';
import imagesRoutes from '../src/routes/images_route.js';

const root = mkdtempSync(join(tmpdir(), 'kb-images-'));
let server: ReturnType<ReturnType<typeof express>['listen']>;
let base = '';

before(() => {
  mkdirSync(join(root, 'book-one'));
  writeFileSync(join(root, 'book-one', 'page_5_0.png'), 'png-bytes');
  mutableEnv.ingestImagesDir = root;
  server = express().use(imagesRoutes).listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
  rmSync(root, { recursive: true, force: true });
});

test('serves an extracted page image across origins', async () => {
  const response = await fetch(`${base}/kb-images/page_5_0.png`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.equal(await response.text(), 'png-bytes');
});

test('still finds the file when the writer drops the page_ prefix', async () => {
  const response = await fetch(`${base}/kb-images/5_0.png`);
  assert.equal(response.status, 200);
});

test('rejects unknown files, traversal and non-image names', async () => {
  for (const name of ['page_6_0.png', '..%2Fsecret.png', 'notes.txt', '%2e%2e%2fpage_5_0.png']) {
    assert.equal((await fetch(`${base}/kb-images/${name}`)).status, 404, name);
  }
});
