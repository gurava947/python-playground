import { createRequire } from 'node:module';
import { cpSync, mkdirSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const packageEntry = require.resolve('pyodide');
const packageDirectory = dirname(packageEntry);
const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputDirectory = join(projectDirectory, 'public', 'pyodide');
const excludedFiles = new Set(['README.md', 'package.json', 'pyodide.d.ts', 'pyodide.js.map', 'pyodide.mjs.map', 'console.html']);

mkdirSync(outputDirectory, { recursive: true });
for (const entry of readdirSync(packageDirectory, { withFileTypes: true })) {
  if (excludedFiles.has(entry.name)) continue;
  cpSync(join(packageDirectory, entry.name), join(outputDirectory, entry.name), { recursive: true });
}
const version = JSON.parse(require('node:fs').readFileSync(join(packageDirectory, 'package.json'), 'utf8')).version;
console.log(`Prepared Pyodide ${version} browser assets.`);
