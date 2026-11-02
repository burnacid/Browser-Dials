'use strict';

const fs = require('fs');
const path = require('path');

const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');

// Accepted icon types → file extension. The extension always comes from this
// map, never from the client's file name, so an upload can't be stored as
// .html/.js and later served as a page. SVG is deliberately not accepted: it
// can carry script.
const MIME_EXTENSIONS = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
};

function extensionForMime(mimetype) {
  return MIME_EXTENSIONS[mimetype] || null;
}

function startsWith(buf, bytes, offset = 0) {
  if (buf.length < offset + bytes.length) return false;
  return bytes.every((b, i) => buf[offset + i] === b);
}

/** Checks the file's leading bytes match a real image of the claimed type. */
function matchesImageSignature(buf, mimetype) {
  switch (mimetype) {
    case 'image/png':
      return startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/jpeg':
      return startsWith(buf, [0xff, 0xd8, 0xff]);
    case 'image/gif':
      return startsWith(buf, [0x47, 0x49, 0x46, 0x38]); // GIF8
    case 'image/webp':
      return startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8);
    case 'image/x-icon':
    case 'image/vnd.microsoft.icon':
      return startsWith(buf, [0x00, 0x00, 0x01, 0x00]);
    default:
      return false;
  }
}

async function fileMatchesImageSignature(filePath, mimetype) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(16);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    return matchesImageSignature(buf.subarray(0, bytesRead), mimetype);
  } finally {
    await handle.close();
  }
}

/** Best-effort delete of a stored icon; only ever touches files in UPLOADS_DIR. */
function safeDeleteUpload(fileName) {
  if (!fileName) return;
  const full = path.join(UPLOADS_DIR, path.basename(String(fileName)));
  fs.unlink(full, () => {});
}

/** Headers for /uploads: never let a stored file run as a page. */
function setUploadHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
}

module.exports = {
  UPLOADS_DIR,
  extensionForMime,
  matchesImageSignature,
  fileMatchesImageSignature,
  safeDeleteUpload,
  setUploadHeaders,
};
