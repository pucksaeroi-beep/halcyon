// Copy the built <App>.app into /Applications (no signing / developer account needed).
import { cpSync, rmSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const name = JSON.parse(readFileSync('package.json', 'utf8')).build.productName;
const rel = 'release';
const dir = readdirSync(rel).find((d) => d.startsWith('mac') && existsSync(join(rel, d, `${name}.app`)));
if (!dir) { console.error(`${name}.app not found — run \`npm run dist\` first`); process.exit(1); }
const dest = `/Applications/${name}.app`;
rmSync(dest, { recursive: true, force: true });
cpSync(join(rel, dir, `${name}.app`), dest, { recursive: true, verbatimSymlinks: true });
console.log('Installed →', dest);
