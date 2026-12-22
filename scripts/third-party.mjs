// Writes public/licenses/THIRD-PARTY.txt: the license of every Rust crate and npm package that
// ends up in the app. Run it with `bun run licenses` after changing any dependency.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { build } from 'vite';

const root = resolve(import.meta.dirname, '..');
const web = join(root, 'web');
const output = join(root, 'public/licenses/THIRD-PARTY.txt');
const target = 'x86_64-pc-windows-msvc';

// These crates are published without a license file. The texts come from their repositories.
const NO_LICENSE_FILE = {
  'alloc-stdlib': 'rust-alloc-no-stdlib.txt',
  'clipboard-win': 'clipboard-win.txt',
  profiling: 'profiling.txt',
  'webview2-com': 'webview2-rs.txt',
  'webview2-com-sys': 'webview2-rs.txt',
};

// Shipped code that neither Cargo nor the package manager lists.
const EXTRA = [
  {
    name: 'Rust standard library',
    license: 'MIT OR Apache-2.0',
    source: 'https://github.com/rust-lang/rust',
    texts: [ownText('rust-std.txt')],
  },
  {
    name: 'Microsoft Edge WebView2 SDK (loader)',
    license: 'BSD-3-Clause',
    source: 'https://www.nuget.org/packages/Microsoft.Web.WebView2',
    texts: [ownText('webview2-sdk.txt')],
  },
  {
    name: 'tslib (part of @tauri-apps/api)',
    license: '0BSD',
    source: 'https://github.com/microsoft/tslib',
    texts: [ownText('tslib.txt')],
  },
];

function ownText(file) {
  return readFileSync(join(import.meta.dirname, 'license-texts', file), 'utf8');
}

function cargo(...args) {
  const manifest = join(root, 'src-tauri/Cargo.toml');
  return execFileSync('cargo', [...args, '--locked', '--manifest-path', manifest], {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
}

const LICENSE_FILE = /^(un)?(licen[cs]es?|copying|copyright|notice)([-_.].*)?$/i;
const NOT_A_LICENSE = /\.(rs|js|json|html|spdx)$/i;
const NOT_SHIPPED = new Set(['node_modules', 'target', 'tests', 'examples', 'benches']);

/** The license files of a package, including those of code it carries in its own folders. */
function licenseFiles(dir, nested) {
  const entries = readdirSync(dir, { withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile() && LICENSE_FILE.test(e.name) && !NOT_A_LICENSE.test(e.name))
    .map((e) => join(dir, e.name));
  const folders = nested
    ? entries.filter((e) => e.isDirectory() && !NOT_SHIPPED.has(e.name)).map((e) => join(dir, e.name))
    : [];
  return [...files, ...folders.flatMap((folder) => licenseFiles(folder, true))].sort();
}

function rustPackages() {
  const metadata = JSON.parse(
    cargo('metadata', '--format-version', '1', '--filter-platform', target)
  );
  const packages = new Map(metadata.packages.map((p) => [p.id, p]));
  const nodes = new Map(metadata.resolve.nodes.map((n) => [n.id, n]));
  const isMacro = (p) => p.targets.some((t) => t.kind.includes('proc-macro'));

  const shipped = new Set();
  const queue = [metadata.resolve.root];
  while (queue.length > 0) {
    const id = queue.pop();
    if (shipped.has(id) || isMacro(packages.get(id))) continue;
    shipped.add(id);
    for (const dep of nodes.get(id).deps) {
      if (dep.dep_kinds.some((k) => k.kind === null)) queue.push(dep.pkg);
    }
  }
  shipped.delete(metadata.resolve.root);

  // The graph above merges the features of build scripts and the app, so it still holds crates
  // that only a build script turns on. `cargo tree` keeps the two apart.
  const tree = cargo('tree', '--target', target, '-e', 'normal,no-proc-macro', '--prefix', 'none', '-f', '{p}');
  const linked = new Set(tree.split(/\r?\n/).map((line) => line.split(' ').slice(0, 2).join(' ')));

  return [...shipped]
    .map((id) => packages.get(id))
    .filter((p) => linked.has(`${p.name} v${p.version}`))
    .map((p) => {
      const files = licenseFiles(dirname(p.manifest_path), true);
      const fallback = NO_LICENSE_FILE[p.name];
      if (files.length === 0 && !fallback) {
        throw new Error(
          `${p.name} ${p.version} has no license file. Add the text from ${p.repository} to scripts/license-texts/ and to NO_LICENSE_FILE.`
        );
      }
      return {
        name: p.name,
        version: p.version,
        license: p.license,
        source: p.repository ?? `https://crates.io/crates/${p.name}`,
        exactSource: `https://crates.io/crates/${p.name}/${p.version}`,
        texts: files.length > 0 ? files.map(readText) : [ownText(fallback)],
        fromRepository: files.length === 0,
      };
    });
}

function readText(file) {
  const text = readFileSync(file, 'utf8');
  // Vite appends the licenses of its own dependencies, which stay in the build tool.
  return basename(file) === 'LICENSE.md' ? text.split('# Licenses of bundled dependencies')[0] : text;
}

/** The folder of the npm package that a file belongs to. */
function packageDir(file) {
  for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir)) {
    const manifest = join(dir, 'package.json');
    if (existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).version) return dir;
  }
  throw new Error(`No package.json for ${file}`);
}

async function npmPackages() {
  const { output: files } = await build({ root: web, logLevel: 'warn', build: { write: false } });
  // Tailwind's base styles are in the stylesheet, which does not list what it was made from.
  const dirs = new Set([join(root, 'node_modules/tailwindcss')]);
  const add = (id) => {
    if (id.startsWith('\0vite/')) dirs.add(join(root, 'node_modules/vite'));
    else if (id.startsWith('\0rolldown/')) dirs.add(join(root, 'node_modules/rolldown'));
    else if (id.includes('node_modules')) dirs.add(packageDir(resolve(web, id.replace(/^\0|\?.*$/g, ''))));
  };
  for (const file of files) {
    for (const id of Object.keys(file.modules ?? {})) add(id);
    for (const id of file.originalFileNames ?? []) add(id);
  }

  return [...dirs].map((dir) => {
    const { name, version, license } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const texts = licenseFiles(dir, false).map(readText);
    if (texts.length === 0) throw new Error(`${name} ${version} has no license file.`);
    return { name, version, license, source: `https://www.npmjs.com/package/${name}`, texts };
  });
}

const RULE = '='.repeat(80);
const numbers = new Map();
const texts = [];

/** Texts that differ only in spacing, punctuation or letter case are printed once. */
function numberOf(text) {
  const key = text.toLowerCase().replaceAll('https:', 'http:').replace(/[^\p{L}\p{N}@]+/gu, ' ').trim();
  if (!numbers.has(key)) {
    texts.push(text.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/^\n+|\n+$/g, ''));
    numbers.set(key, texts.length);
  }
  return numbers.get(key);
}

function describe(p) {
  const refs = [...new Set(p.texts.map(numberOf))].map((n) => `[${n}]`).join(' ');
  const lines = [[p.name, p.version].filter(Boolean).join(' '), `  ${p.license}, text ${refs}`, `  ${p.source}`];
  if (/MPL/.test(p.license)) lines.push(`  Source code of this version, unmodified: ${p.exactSource}`);
  if (p.fromRepository) lines.push('  Published without a license file. The text is from its repository.');
  return lines.join('\n');
}

const byName = (a, b) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : a.version < b.version ? -1 : a.version > b.version ? 1 : 0;
const rust = rustPackages().sort(byName);
const npm = (await npmPackages()).sort(byName);
const section = (title, packages) => `${title}\n\n${packages.map(describe).join('\n\n')}`;

const parts = [
  `Third-party software in TooweyPicker

TooweyPicker contains the software listed here. Each entry names its license and
points to the numbered texts at the end of this file. Where a package comes with
several texts, all of them are included. Tools that only build the app are not
listed. The model, font and icons have their own files next to this one.

Generated by scripts/third-party.mjs. Do not edit it by hand.`,
  section('RUST CRATES', rust),
  section('NPM PACKAGES', npm),
  section('OTHER', EXTRA),
];
const body = [
  ...parts,
  ...texts.map((text, i) => `[${i + 1}]\n\n${text}`),
].join(`\n\n${RULE}\n\n`);
writeFileSync(output, `${body}\n`);
console.log(
  `${rust.length} crates, ${npm.length} npm packages, ${texts.length} license texts, ${Math.round(Buffer.byteLength(body) / 1024)} KB`
);
