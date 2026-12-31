'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const { resolveMediaUrlToFilePath } = require('./src/main/index.js');
const { formatFfconcatPath } = require('./src/main/montage_builder.js');
const TimecodeUtils = require('./src/renderer/timecode_utils.js');

console.log('====================================================');
console.log('Running Windows / Cross-Platform Compatibility Suite');
console.log('====================================================');

// 1. resolveMediaUrlToFilePath on Linux
assert.strictEqual(
  resolveMediaUrlToFilePath('media-file:///home/twinber/a%20b/shot.png', 'linux'),
  '/home/twinber/a b/shot.png',
  'Linux standard media-file:/// path'
);
assert.strictEqual(
  resolveMediaUrlToFilePath('media-file://home/twinber/shot.png', 'linux'),
  '/home/twinber/shot.png',
  'Linux media-file://host/path'
);
console.log('✓ Linux media-file:// resolution passed.');

// 2. resolveMediaUrlToFilePath on Windows
assert.strictEqual(
  resolveMediaUrlToFilePath('media-file:///C:/Users/Samuel/Mi%20Proyecto/shot.png', 'win32'),
  'C:\\Users\\Samuel\\Mi Proyecto\\shot.png',
  'Windows drive letter with leading slash and spaces'
);
assert.strictEqual(
  resolveMediaUrlToFilePath('media-file://C:/Users/Samuel/shot.png', 'win32'),
  'C:\\Users\\Samuel\\shot.png',
  'Windows drive letter as URL host with colon'
);
assert.strictEqual(
  resolveMediaUrlToFilePath('media-file://c/Users/Samuel/shot.png', 'win32'),
  'C:\\Users\\Samuel\\shot.png',
  'Windows lowercase single-letter drive host'
);
assert.strictEqual(
  resolveMediaUrlToFilePath('media-file://nas/share/shot.mp4', 'win32'),
  '\\\\nas\\share\\shot.mp4',
  'Windows UNC network path'
);
console.log('✓ Windows media-file:// resolution passed.');

// 3. Round-trip with toMediaUrl
const linuxPath = '/home/twinber/Mi Proyecto/escena 01.mp4';
assert.strictEqual(
  resolveMediaUrlToFilePath(TimecodeUtils.toMediaUrl(linuxPath), 'linux'),
  linuxPath,
  'Linux round-trip toMediaUrl -> resolveMediaUrlToFilePath'
);

const winPath = 'C:\\Users\\Samuel\\Mi vídeo.mp4';
assert.strictEqual(
  resolveMediaUrlToFilePath(TimecodeUtils.toMediaUrl(winPath), 'win32'),
  winPath,
  'Windows round-trip toMediaUrl -> resolveMediaUrlToFilePath'
);
console.log('✓ Round-trip toMediaUrl tests passed.');

// 4. formatFfconcatPath
assert.strictEqual(
  formatFfconcatPath("C:\\Users\\Samuel's Videos\\shot 01.mp4"),
  "C:/Users/Samuel'\\''s Videos/shot 01.mp4",
  'Windows ffconcat backslash and single-quote escaping'
);
assert.strictEqual(
  formatFfconcatPath('/home/twinber/shot_01.mp4'),
  '/home/twinber/shot_01.mp4',
  'Linux ffconcat path preserved'
);
console.log('✓ formatFfconcatPath tests passed.');

// 5. Static check: no .split('/') in src/renderer/*.js except score_parser.js
const rendererDir = path.join(__dirname, 'src', 'renderer');
const rendererFiles = fs.readdirSync(rendererDir).filter((f) => f.endsWith('.js') && f !== 'score_parser.js');
const offenders = [];
for (const file of rendererFiles) {
  const content = fs.readFileSync(path.join(rendererDir, file), 'utf8');
  if (content.includes(".split('/')")) {
    offenders.push(file);
  }
}
assert.deepStrictEqual(offenders, [], `Found raw .split('/') in renderer files: ${offenders.join(', ')}`);
console.log('✓ Static renderer path-splitting check passed.');

console.log('====================================================');
console.log('✔ ALL WINDOWS / CROSS-PLATFORM COMPAT TESTS PASSED');
console.log('====================================================');
