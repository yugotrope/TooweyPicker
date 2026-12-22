// Prints the text of a release from its section in CHANGELOG.md:
// `node scripts/release-notes.mjs v1.0.0`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const version = (process.argv[2] ?? '').replace(/^v/, '');
const changelog = readFileSync(join(import.meta.dirname, '..', 'CHANGELOG.md'), 'utf8');

const sections = changelog.split(/^## /m).slice(1);
const section = sections.find((text) => text.split(/\s/, 1)[0] === version);
const changes = section?.slice(section.indexOf('\n')).trim();
if (!changes) {
  console.error(`CHANGELOG.md has no text for version "${version}".`);
  process.exit(1);
}

console.log(`${changes}

**Download:** choose the \`-setup.exe\` file if you are not sure. The installers are not signed yet, so Windows may warn you before it runs them.`);
