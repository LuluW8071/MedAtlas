import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { Router } from 'express';

import { env } from '../config/env.js';

const router = Router();
const SAFE_NAME = /^[\w.-]+\.(png|jpe?g|webp)$/i;

/** Page images extracted at ingest. Chunk text links them as `images/<file>`; the client rewrites that to this route. */
router.get('/kb-images/:file', (request, response) => {
  const file = String(request.params.file);
  const root = resolve(env.ingestImagesDir);
  const dirs = SAFE_NAME.test(file) && existsSync(root)
    ? readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => join(root, entry.name))
    : [];
  // Small writer models sometimes drop the `page_` prefix from a ref, so try both spellings.
  const names = [file, file.startsWith('page_') ? file.slice(5) : `page_${file}`];
  const found = names.flatMap(name => dirs.map(dir => join(dir, name))).find(existsSync);
  if (!found) {
    response.status(404).json({ error: 'Image not found' });
    return;
  }
  response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  response.setHeader('Cache-Control', 'public, max-age=86400');
  response.sendFile(found);
});

export default router;
