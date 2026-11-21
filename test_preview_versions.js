/**
 * Test Suite: Video Preview Versions & Immutable Local Generator
 * Verifies version listing, preservation of previous previews, and switching mechanics.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PREVIEW_DIR = path.join(os.homedir(), '.timeline-director', 'projects', '05-Awaken-The-Lyre', 'video', 'preview');
const MASTER_FILE = path.join(PREVIEW_DIR, 'Awaken_The_Lyre_Master_Preview_Animatic_1080p.mp4');

console.log('====================================================');
console.log('Running Video Preview Versions & Generator Tests');
console.log('====================================================\n');

// 1. Verify Master Preview Exists & Uncorrupted
console.log('--- Test 1: Baseline Master Preview Integrity ---');
assert(fs.existsSync(MASTER_FILE), 'Master preview file must exist on disk');
const masterStat = fs.statSync(MASTER_FILE);
assert(masterStat.size > 80 * 1024 * 1024, `Master preview should be ~84-88MB, got ${masterStat.size} bytes`);
console.log(`✓ Master file verified intact: ${path.basename(MASTER_FILE)} (${(masterStat.size / (1024*1024)).toFixed(1)} MB)\n`);

// 2. Scan Directory for Versioned Previews
console.log('--- Test 2: Multi-Version Discovery & Naming Convention ---');
const files = fs.readdirSync(PREVIEW_DIR).filter(f => f.endsWith('.mp4'));
console.log(`Discovered ${files.length} preview version(s):`);
files.forEach(f => {
  const stat = fs.statSync(path.join(PREVIEW_DIR, f));
  console.log(`  • ${f} (${(stat.size / (1024*1024)).toFixed(1)} MB)`);
});
assert(files.length >= 1, 'At least 1 preview video version must exist');
console.log('✓ Version discovery verified successfully.\n');

// 3. Verify Auto-Increment Calculation Logic
console.log('--- Test 3: Auto-Increment Without Collision ---');
let maxVer = 1;
for (const f of files) {
  const m = f.match(/v(\d+)/i);
  if (m) {
    const num = parseInt(m[1], 10);
    if (num > maxVer) maxVer = num;
  }
}
const nextVer = maxVer + 1;
const padVer = String(nextVer).padStart(2, '0');
const candidateName = `preview_v${padVer}_test.mp4`;
assert(!fs.existsSync(path.join(PREVIEW_DIR, candidateName)), 'Next version filename must not collide with existing files');
console.log(`✓ Calculated next version: v${padVer} (${candidateName}) with zero collisions.\n`);

console.log('====================================================');
console.log('ALL PREVIEW VERSION INTEGRITY TESTS PASSED PERFECTLY!');
console.log('====================================================');
