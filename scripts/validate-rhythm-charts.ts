/**
 * Stadium chart gate (doc 72): every row of `RHYTHM_SONGS` has a chart file,
 * every chart file in `public/beatmaps/` has a row, and every chart passes
 * `validateRhythmChart` (format v2) with its file name as its id.
 *
 * Run: pnpm run rhythm:validate  (or with a path: pnpm run rhythm:validate -- my-song.json)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

import { RHYTHM_SONGS } from '../src/app/features/rhythm/config/rhythm.config.ts';
import { validateRhythmChart } from '../src/app/features/rhythm/lib/rhythm-chart.ts';

const dir = join(import.meta.dirname, '..', 'public', 'beatmaps');
const explicit = process.argv.slice(2).filter(arg => arg.endsWith('.json'));
const files = explicit.length > 0 ? explicit : readdirSync(dir).filter(name => name.endsWith('.json')).map(name => join(dir, name));

let failed = false;
for (const file of files) {
    const id = basename(file, '.json');
    const verdict = validateRhythmChart(JSON.parse(readFileSync(file, 'utf8')));
    if (!verdict.ok) {
        failed = true;
        console.error(`✗ ${file}`);
        for (const error of verdict.errors) console.error(`    ${error}`);
        continue;
    }
    if (verdict.chart.id !== id) {
        failed = true;
        console.error(`✗ ${file}: id "${verdict.chart.id}" must match the file name "${id}"`);
        continue;
    }
    const counts = Object.entries(verdict.chart.difficulties)
        .map(([name, diff]) => `${name} ${diff?.notes.length ?? 0}`)
        .join(', ');
    const row = RHYTHM_SONGS.find(song => song.id === id);
    if (!row) {
        failed = explicit.length === 0;
        console.error(`${explicit.length ? '!' : '✗'} ${file}: valid, but no RHYTHM_SONGS row in rhythm.config.ts yet`);
        continue;
    }
    console.log(`✓ ${id}: "${verdict.chart.title}", ${verdict.chart.timing.bpm} BPM, ${counts}`);
}
if (explicit.length === 0) {
    const present = new Set(files.map(file => basename(file, '.json')));
    for (const song of RHYTHM_SONGS) {
        if (!present.has(song.id)) {
            failed = true;
            console.error(`✗ RHYTHM_SONGS row "${song.id}" has no public/beatmaps/${song.id}.json`);
        }
    }
}
process.exit(failed ? 1 : 0);
