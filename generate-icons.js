/**
 * generate-icons.js — renders the extension PNG icons from the SVG sources in
 * assets/icon/ using a locally installed Chrome or Edge (headless). No npm
 * packages needed.
 *
 * Usage: node generate-icons.js
 * Set CHROME_PATH if your browser isn't found automatically.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SRC_DIR = path.join(__dirname, 'assets', 'icon');
const OUT_DIR = path.join(__dirname, 'extension', 'icons');
const PORTAL_FAVICON = path.join(__dirname, 'server', 'public', 'portal', 'favicon.svg');

// 16px gets a simplified, pixel-aligned drawing; larger sizes use the full one.
const TARGETS = [
  { size: 16, source: 'icon-16.svg' },
  { size: 32, source: 'icon.svg' },
  { size: 48, source: 'icon.svg' },
  { size: 128, source: 'icon.svg' },
];

const BROWSER_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge',
].filter(Boolean);

function findBrowser() {
  const found = BROWSER_CANDIDATES.find(p => fs.existsSync(p));
  if (!found) {
    throw new Error('No Chrome/Edge found. Set CHROME_PATH to your browser executable.');
  }
  return found;
}

// Headless Chrome won't make tiny windows, so render on a fixed canvas at
// a device scale factor that makes the icon exactly `size` device pixels,
// then crop by giving the screenshot exactly that viewport.
function render(browser, svgFile, size, outFile, tmpDir) {
  const svg = fs.readFileSync(svgFile, 'utf8');
  const VIEW = 256; // CSS px viewport
  const scale = size / VIEW;
  const html = `<!doctype html><html><head><style>
    html,body{margin:0;padding:0;background:transparent;overflow:hidden}
    img{display:block;width:${VIEW}px;height:${VIEW}px}
  </style></head><body><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"></body></html>`;
  const htmlFile = path.join(tmpDir, `icon-${size}.html`);
  fs.writeFileSync(htmlFile, html);

  execFileSync(browser, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--user-data-dir=${path.join(tmpDir, 'profile')}`,
    '--default-background-color=00000000',
    `--force-device-scale-factor=${scale}`,
    `--window-size=${VIEW},${VIEW}`,
    `--screenshot=${outFile}`,
    `file:///${htmlFile.replace(/\\/g, '/')}`,
  ], { stdio: 'ignore' });

  const png = fs.readFileSync(outFile);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (width !== size || height !== size) {
    throw new Error(`${path.basename(outFile)} came out ${width}x${height}, expected ${size}x${size}`);
  }
}

function main() {
  const browser = findBrowser();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bd-icons-'));
  fs.mkdirSync(OUT_DIR, { recursive: true });

  try {
    for (const { size, source } of TARGETS) {
      const out = path.join(OUT_DIR, `icon${size}.png`);
      render(browser, path.join(SRC_DIR, source), size, out, tmpDir);
      console.log(`Written ${path.relative(__dirname, out)}`);
    }
    fs.copyFileSync(path.join(SRC_DIR, 'icon.svg'), PORTAL_FAVICON);
    console.log(`Written ${path.relative(__dirname, PORTAL_FAVICON)}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
