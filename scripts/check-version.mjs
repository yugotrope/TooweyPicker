// Checks that all four version numbers are the same, and that they match the release tag if one
// is given: `node scripts/check-version.mjs v1.0.0`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

const versions = {
  'package.json': JSON.parse(read('package.json')).version,
  'src-tauri/tauri.conf.json': JSON.parse(read('src-tauri/tauri.conf.json')).version,
  'src-tauri/Cargo.toml': /^\[package\][^[]*?^version = "([^"]+)"/m.exec(read('src-tauri/Cargo.toml'))?.[1],
  'src-tauri/Cargo.lock': /^name = "toowey-picker"\r?\nversion = "([^"]+)"/m.exec(
    read('src-tauri/Cargo.lock')
  )?.[1],
};
const tag = process.argv[2];
const expected = tag === undefined ? versions['package.json'] : tag.replace(/^v/, '');

let ok = tag === undefined || tag.startsWith('v');
if (!ok) console.error(`The tag "${tag}" does not start with v.`);
for (const [file, version] of Object.entries(versions)) {
  if (version === expected) continue;
  ok = false;
  console.error(`${file} has version ${version}, expected ${expected}.`);
}
if (!ok) process.exit(1);
console.log(`All versions are ${expected}.`);
