import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';

import express from 'express';

import { byEmail, rateLimit } from '../src/service/rate_limit.js';

test('limits each key within a window and resets after it', async () => {
  const app = express().use(express.json());
  app.post('/login', rateLimit(2, 200, byEmail), (_request, response) => { response.json({ ok: true }); });
  const server = app.listen(0);
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/login`;
  const post = (email: string) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });

  try {
    assert.equal((await post('a@x.io')).status, 200);
    assert.equal((await post(' A@X.io ')).status, 200);
    const blocked = await post('a@x.io');
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
    assert.equal((await post('b@x.io')).status, 200);
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.equal((await post('a@x.io')).status, 200);
  } finally {
    server.close();
  }
});
