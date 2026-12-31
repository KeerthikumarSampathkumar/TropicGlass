// Stops a release being built from demo data or unreadable files.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'public/data';
let bad = 0;
for (const f of readdirSync(root, { recursive: true }).filter((n) => n.endsWith('.json'))) {
  try {
    if (JSON.parse(readFileSync(join(root, f), 'utf8')).demo) throw new Error('is demo data');
  } catch (e) {
    console.error(`${f}: ${e.message}`);
    bad++;
  }
}
if (bad) process.exit(1);
console.log('Data files are readable and contain no demo data.');
