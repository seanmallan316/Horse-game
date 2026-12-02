// Draco-compress the GLB models the game ships (run after the Blender scripts re-export them).
//
//   npm run compress-models
//
// For every public/models/*.glb that is not Draco-compressed yet, the original is copied to
// models-src/ (kept, not shipped) and a Draco version replaces it in public/models/. Files that are
// already compressed are skipped, so it is safe to run again after re-exporting a few models.
// The decoder the game uses at runtime is the copy in public/draco/ (from three's examples), so
// nothing is fetched from the internet at runtime. This script itself uses npx to run
// @gltf-transform/cli (a dev-time download only).
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const pub = join(root, 'public/models');
const src = join(root, 'models-src');
mkdirSync(src, { recursive: true });

function isDraco(file) {
  const b = readFileSync(file);
  if (b.readUInt32LE(0) !== 0x46546c67) return false; // 'glTF'
  const len = b.readUInt32LE(12);
  const json = b.subarray(20, 20 + len).toString('utf8');
  return json.includes('KHR_draco_mesh_compression');
}

let before = 0;
let after = 0;
for (const f of readdirSync(pub).filter((n) => n.endsWith('.glb')).sort()) {
  const p = join(pub, f);
  if (isDraco(p)) {
    console.log(`skip  ${f} (already compressed)`);
    continue;
  }
  const kept = join(src, f);
  copyFileSync(p, kept);
  const a = statSync(kept).size;
  execFileSync('npx', ['--yes', '@gltf-transform/cli@4.1.1', 'draco', kept, p, '--method', 'edgebreaker'], { stdio: 'ignore' });
  if (!existsSync(p) || !isDraco(p)) {
    copyFileSync(kept, p);
    console.log(`FAIL  ${f} (kept the original)`);
    continue;
  }
  const b = statSync(p).size;
  before += a;
  after += b;
  console.log(`draco ${f}  ${(a / 1024).toFixed(0)} KB -> ${(b / 1024).toFixed(0)} KB`);
}
if (before) console.log(`total ${(before / 1048576).toFixed(2)} MB -> ${(after / 1048576).toFixed(2)} MB`);
