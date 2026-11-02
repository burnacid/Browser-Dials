'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const express = require('express');

const dialsRouter = require('../routes/dials');
const { UPLOADS_DIR, extensionForMime, matchesImageSignature } = require('../lib/uploads');

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

async function withDialsServer(fn) {
  const app = express();
  app.use((req, res, next) => {
    req.auth = { userId: 'user-1' };
    next();
  });
  app.use('/dials', dialsRouter);
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function uploadIcon(baseUrl, content, type, fileName) {
  const form = new FormData();
  form.append('icon', new Blob([content], { type }), fileName);
  return fetch(`${baseUrl}/dials/dial-1/icon`, { method: 'POST', body: form });
}

function listUploads() {
  return fs.readdirSync(UPLOADS_DIR).filter(name => name !== '.gitkeep');
}

test('extensionForMime maps only raster image types and never SVG', () => {
  assert.equal(extensionForMime('image/png'), '.png');
  assert.equal(extensionForMime('image/jpeg'), '.jpg');
  assert.equal(extensionForMime('image/svg+xml'), null);
  assert.equal(extensionForMime('text/html'), null);
});

test('matchesImageSignature checks real file bytes', () => {
  assert.equal(matchesImageSignature(PNG_BYTES, 'image/png'), true);
  assert.equal(matchesImageSignature(Buffer.from('<script>alert(1)</script>'), 'image/png'), false);
  assert.equal(matchesImageSignature(PNG_BYTES, 'image/jpeg'), false);
});

test('icon upload rejects HTML disguised as a PNG and leaves no file behind', async () => {
  const before = listUploads();
  await withDialsServer(async (baseUrl) => {
    const res = await uploadIcon(baseUrl, '<html><script>alert(1)</script></html>', 'image/png', 'evil.html');
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, 'INVALID_ICON_UPLOAD');
  });
  // Deletion is best-effort async; give it a moment.
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(listUploads(), before);
});

test('icon upload rejects SVG', async () => {
  await withDialsServer(async (baseUrl) => {
    const res = await uploadIcon(baseUrl, '<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'image/svg+xml', 'x.svg');
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, 'INVALID_ICON_UPLOAD');
  });
});
