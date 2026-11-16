#!/usr/bin/env node
/**
 * Stale-path check for the feature layout: finds a path under `src/app`
 * that code, a script or a test names as text and that no longer exists.
 *
 * `move.mjs` rewrites imports and the literal paths it can recognize. This
 * reads every string for what looks like an app path, written whole
 * (`'app/shared/config/x.ts'`) or as `join()` segments
 * (`'app', 'shared', 'config', 'x.ts'`), and reports the ones that name
 * nothing. Prose mentions are skipped: only a path that ends in a file
 * extension, or a segment list, is checked.
 *
 * Usage: node scripts/restructure/check-paths.mjs   (exit 1 when any is stale)
 */
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP = join(ROOT, 'src/app');
const files = execFileSync('git', ['ls-files', 'src', 'scripts', 'e2e', '*.mjs', '*.json'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 })
    .split('\n')
    .filter(file => /\.(ts|mts|mjs|cjs|js|json)$/.test(file) && !file.startsWith('scripts/restructure/') && !/\.test\.mjs$/.test(file) && !/(^|\/)(node_modules|goldens)\//.test(file) && file !== 'eslint-suppressions.json');

const exists = path => ['', '.ts'].some(suffix => existsSync(join(APP, path + suffix)));
const WHOLE = /(?<![\w.-])(?:src\/app\/|app\/|(?<=['"`/}]))((?:core|shared|features)\/[\w./-]+\.(?:ts|scss|html|json))(?![\w-])/g;
const SEGMENTS = /(['"])(core|shared|features)\1((?:\s*,\s*(['"])[\w.-]+\4)+)/g;
const IMPORT_LINE = /^\s*(?:import\b|export\b.*\bfrom\b|\}\s*from\b)|\bfrom\s+['"]|\bimport\(|\bvi\.(?:mock|doMock|importActual)\(|\brequire\(/;

const stale = [];
for (const file of files) {
    const lines = readFileSync(join(ROOT, file), 'utf8').split('\n');
    const text = lines.join('\n');
    for (const match of text.matchAll(SEGMENTS)) {
        if (!match[0].includes('\n')) continue; // one-line lists are read below, with their line
        const path = [match[2], ...[...match[3].matchAll(/(['"])([\w.-]+)\1/g)].map(part => part[2])].join('/');
        if (path.split('/').length >= 3 && !exists(path)) stale.push(`${file}:${text.slice(0, match.index).split('\n').length}  ${path}`);
    }
    lines.forEach((line, index) => {
        if (IMPORT_LINE.test(line)) return; // the compiler checks these
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return; // prose
        for (const match of line.matchAll(WHOLE)) {
            if (/[*{}$<>]/.test(match[1])) continue;
            if (!exists(match[1])) stale.push(`${file}:${index + 1}  ${match[1]}`);
        }
        for (const match of line.matchAll(SEGMENTS)) {
            const path = [match[2], ...[...match[3].matchAll(/(['"])([\w.-]+)\1/g)].map(part => part[2])].join('/');
            if (path.split('/').length < 3) continue; // a word list, not a path
            if (!exists(path)) stale.push(`${file}:${index + 1}  ${path}`);
        }
    });
}
if (stale.length) {
    console.error(`${stale.length} paths under src/app name nothing:`);
    for (const entry of stale) console.error('  ' + entry);
    process.exit(1);
}
console.log(`no stale src/app paths in ${files.length} files`);
