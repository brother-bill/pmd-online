/**
 * Measure every music track's loop seam, and write where each one loops
 * (`src/app/shared/config/music-loops.generated.ts`, read by `loopPoint` in
 * `music-registry.ts` and played by `MusicService`).
 *
 *   pnpm run measure:music-loops                        measure all, write the table and the report
 *   pnpm run measure:music-loops -- --only <regex>      print those tracks, write nothing
 *   pnpm run measure:music-loops -- --clips             also cut a before and an after clip of every seam
 *
 * `--clips` writes to `records/captures/music-loops/` (`scripts/lib/
 * records-dir.cjs`), never into this repository: the clips are the
 * soundtrack's audio. "Before" is what the file does looped whole, its last
 * eight seconds into its first eight; "after" is eight seconds either side of
 * the new seam. `index.html` there plays every pair, and `reported.html` has
 * the tracks players named inside it, one file to send to a phone.
 *
 * How a loop is found: `music-loops-core.ts`. The files are downloaded once
 * into `tmp/music-loops/` (gitignored; 1.7 GB) from the asset tree
 * (`ASSET_BASE_URL`). Nothing is uploaded and no file is edited.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { BALANCE } from '../../src/app/shared/config/balance.config.ts';
import { musicTrackPath } from '../../src/app/shared/config/music-registry.ts';
import { assetBase } from '../assets/asset-base.ts';
import { recordsDir } from '../lib/records-dir.cjs';
import { lameGapless } from './encode-mp3.ts';
import { LOOP_RATE, findLoop, findSplice, levelDb, quietEnds, usualLevelDb } from './music-loops-core.ts';
import type { FoundLoop, Splice } from './music-loops-core.ts';

const APP_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CACHE = join(APP_ROOT, 'tmp', 'music-loops');
const TABLE = join(APP_ROOT, 'src/app/shared/config/music-loops.generated.ts');
const REPORT = join(APP_ROOT, 'docs/audit/music-loops.md');
const CLIP_RATE = 44_100;
const CLIP_S = 8;
const WORKERS = 4;
const run = promisify(execFile);

/**
 * Loop lengths settled by hand, in seconds, where a repeated phrase looks as
 * good as the loop to the search. Rescue Team DX kept Blue Rescue Team's
 * tempos, so a DX file with a Blue counterpart takes the length Blue's two
 * full passes give; the rest take the longest length that agrees over all of
 * the file's overlap. The finder still settles the last 30 ms itself.
 */
const REVIEWED: Readonly<Record<string, number>> = {
    // The two Blue files whose passes differ by a beat: only the last stretch repeats exactly.
    'blue_rescue_team/1-15-friend-area-field': 35.18,
    'blue_rescue_team/1-17-friend-area-forest': 55.81,
    // The second pass adds a part, so only its last eight seconds match the first.
    'blue_rescue_team/1-27-silent-chasm': 70.93,
    // Blue's lengths.
    'rescue_team_dx/1-33-mt-thunder-peak': 93.7,
    'rescue_team_dx/1-34-great-canyon': 57.6,
    'rescue_team_dx/1-38-lapis-cave': 49.5,
    'rescue_team_dx/1-42-mt-blaze-peak': 70.24,
    'rescue_team_dx/1-43-escape-through-the-snow': 46.83,
    'rescue_team_dx/1-45-frosty-grotto': 90.35,
    'rescue_team_dx/1-50-magma-cavern-pit': 121.46,
    'rescue_team_dx/1-53-sky-tower': 188.73,
    'rescue_team_dx/1-56-defy-the-legends-versus-legendary': 99.56,
    'rescue_team_dx/1-6-there-s-trouble': 36.92,
    // No counterpart: the longest length the whole overlap agrees on.
    'rescue_team_dx/1-30-danger-there-s-trouble': 25.26,
    'rescue_team_dx/1-37-run-away-fugitives': 66.21,
    'rescue_team_dx/1-52-dream-eater': 46.83,
    'rescue_team_dx/1-66-friend-area-rainbow-peak': 46.22,
    'rescue_team_dx/2-2-at-the-end-of-the-road-alternate-arrangement-1': 16.94,
    'rescue_team_dx/2-5-danger-there-s-trouble-alternate-arrangement-1': 28.22,
    'rescue_team_dx/2-6-danger-there-s-trouble-alternate-arrangement-2': 32,
    'rescue_team_dx/2-7-danger-there-s-trouble-alternate-arrangement-3': 36.92,
};

/**
 * Left to loop as they are. The night's song was cut to loop, the two originals have their own seam
 * (`BALANCE.musicLoop`), and the title film's loop is cut to the title theme's
 * length (`TITLE_SCREEN_LOOP_FRAMES`).
 */
const LEFT_ALONE: Readonly<Record<string, string>> = {
    'custom/wayfarers-rest': 'starts over under its own fade (`BALANCE.musicLoop.wayfarersRest`)',
    'custom/realm-of-sovereign-grimoire': 'cut to loop, at its own points (`BALANCE.musicLoop.sovereignGrimoire`)',
    'original/night-town': 'its own seam already (`BALANCE.musicLoop.nightTown`)',
    'original/sacred-shrine': 'its own seam already (`BALANCE.musicLoop.sacredShrine`)',
    'rescue_team_dx/1-2-title-screen': 'the title film is cut to this file\'s length',
};
/** Pieces with an ending, where a repeated phrase is not a loop: only searched for a quiet end. */
const HAS_AN_ENDING: ReadonlySet<string> = new Set(['rescue_team_dx/1-61-ending-1', 'rescue_team_dx/1-63-time-of-reunion-1']);

/**
 * Pieces that neither loop inside the file nor end in quiet, crossfaded from
 * their last moments into their top over this many milliseconds, as Night Town
 * is. Puzzling is one whole loop with 80 ms to spare, so it gets exactly that.
 */
const HARD_ENDS: Readonly<Record<string, number>> = {
    'rescue_team_dx/1-31-silent-chasm': 250,
    'rescue_team_dx/1-57-rayquaza-defeated': 250,
    'rescue_team_dx/1-81-puzzling': 80,
    'rescue_team_dx/1-9-mission-clear': 250,
};

/** The tracks behind the places players named on 2026-12-24. */
const REPORTED: Readonly<Record<string, string>> = {
    'rescue_team_dx/1-10-rescue-team-base': 'Decorating (the home and base camp theme)',
    'blue_rescue_team/1-39-frosty-forest': 'Frosty Forest',
    'rescue_team_dx/1-49-magma-cavern': 'Magma Cavern',
    'rescue_team_dx/1-50-magma-cavern-pit': 'Magma Cavern Pit',
    'rescue_team_dx/1-27-boss-battle': 'Kecleon thief (and every unscripted boss)',
    'explorers_of_sky/1-64-temporal-tower': 'Temporal Tower',
    'rescue_team_dx/1-11-thunderwave-cave': 'Lightning Field',
    'rescue_team_dx/1-13-pokemon-square': 'Town Square',
};

/** One track's seam: as it was, and as the table makes it. */
interface Measured {
    readonly id: string;
    readonly durationS: number;
    /** The file's last second against its usual level, dB. */
    readonly endDb: number;
    /** Silence (under -60 dBFS) across the file's end and start, ms. */
    readonly silenceMs: number;
    /** The header that lets a player trim the encoder's padding. */
    readonly gapless: boolean;
    readonly loop: FoundLoop | null;
    readonly splice: Splice | null;
    /** A piece with an ending: it starts over from the top this many seconds before its file ends. */
    readonly tailS: number | null;
}

/** The finder and the settings a measurement came from: a change to any of them measures again. */
const SETTINGS = createHash('sha1')
    .update(readFileSync(fileURLToPath(import.meta.url)))
    .update(readFileSync(join(APP_ROOT, 'scripts/audio/music-loops-core.ts')))
    .update(JSON.stringify(BALANCE.musicLoop.points))
    .digest('hex');

const fileOf = (id: string): string => join(CACHE, musicTrackPath(id));

async function samples(id: string, rate: number, channels: number): Promise<Float32Array> {
    const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', fileOf(id), '-ac', `${channels}`, '-ar', `${rate}`, '-f', 'f32le', '-'], {
        encoding: 'buffer',
        maxBuffer: 1 << 30,
    });
    return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.byteLength));
}

/** `measure`, or what the last run with the same settings found, kept beside the file. */
async function measured(id: string): Promise<Measured> {
    const kept = `${fileOf(id)}.json`;
    if (existsSync(kept)) {
        const { settings, result } = JSON.parse(readFileSync(kept, 'utf8')) as { settings: string; result: Measured };
        if (settings === SETTINGS) return result;
    }
    const result = await measure(id);
    writeFileSync(kept, JSON.stringify({ settings: SETTINGS, result }));
    return result;
}

async function measure(id: string): Promise<Measured> {
    const x = await samples(id, LOOP_RATE, 1);
    const durationS = x.length / LOOP_RATE;
    const { leadMs, crossfadeMs, tailMinMs } = BALANCE.musicLoop.points;
    const ends = quietEnds(x, LOOP_RATE);
    // The silence before its first sound counts too: the next pass starts that much sooner.
    const quietS = ends.headS + ends.tailS;
    let silent = 0;
    for (let i = x.length - 1; i >= 0 && Math.abs(x[i]) < 0.001; i--) silent++;
    for (let i = 0; i < x.length && Math.abs(x[i]) < 0.001; i++) silent++;
    const skipped = id in LEFT_ALONE;
    const hardEnd = HARD_ENDS[id];
    const loop = skipped || HAS_AN_ENDING.has(id) || id in HARD_ENDS ? null : findLoop(x, REVIEWED[id]);
    return {
        id,
        durationS,
        endDb: levelDb(x, LOOP_RATE, durationS - 1, 1) - usualLevelDb(x, LOOP_RATE),
        silenceMs: (silent / LOOP_RATE) * 1000,
        gapless: lameGapless(readFileSync(fileOf(id))) !== null,
        loop,
        splice: loop && findSplice(x, loop, leadMs / 1000, crossfadeMs / 1000),
        tailS: hardEnd !== undefined ? hardEnd / 1000 : !loop && !skipped && quietS >= tailMinMs / 1000 ? quietS : null,
    };
}

/** Where the playing pass is left and the next one joined, or null for a track left as it is. */
function newSeam(m: Measured): { readonly startS: number; readonly endS: number } | null {
    if (m.splice) return m.splice;
    return m.tailS === null ? null : { startS: 0, endS: m.durationS - m.tailS };
}

/** Eight seconds up to the seam and eight after it, as MP3: the file looped whole, and the new seam. */
async function cutClips(m: Measured, dir: string): Promise<void> {
    const point = newSeam(m);
    if (!point) return;
    const x = await samples(m.id, CLIP_RATE, 2);
    const frames = x.length / 2;
    const side = CLIP_S * CLIP_RATE;
    const at = (frame: number, channel: number) => (frame >= 0 && frame < frames ? x[frame * 2 + channel] : 0);
    const before = new Float32Array(side * 4);
    const after = new Float32Array(side * 4);
    const end = Math.round(point.endS * CLIP_RATE);
    const start = Math.round(point.startS * CLIP_RATE);
    // `MediaVolume.fadeTo`'s curve: an exponential that has covered 98% by its end.
    const out = m.splice ? BALANCE.musicLoop.points.crossfadeMs / 1000 : m.durationS - point.endS;
    for (let i = 0; i < side * 2; i++) {
        const t = (i - side) / CLIP_RATE;
        const leaving = t < 0 ? 1 : t < out ? Math.exp((-4 * t) / out) : 0;
        const joining = t < 0 ? 0 : m.splice || m.id in HARD_ENDS ? 1 - leaving : 1;
        for (const c of [0, 1]) {
            before[i * 2 + c] = i < side ? at(frames - side + i, c) : at(i - side, c);
            after[i * 2 + c] = leaving * at(end - side + i, c) + joining * at(start - side + i, c);
        }
    }
    const base = join(dir, m.id.replace(/\.mp3$/, '').replaceAll('/', '__'));
    await Promise.all(
        Object.entries({ before, after }).map(async ([name, pcm]) => {
            const encode = run('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', `${CLIP_RATE}`, '-ac', '2', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '128k', `${base}.${name}.mp3`]);
            encode.child.stdin!.end(Buffer.from(pcm.buffer));
            await encode;
        }),
    );
}

type Job = { readonly measure: string } | { readonly clips: Measured; readonly dir: string };

/** Run every job on the workers, results in the jobs' order. */
async function onWorkers<T>(jobs: readonly Job[]): Promise<T[]> {
    const results: T[] = [];
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(WORKERS, jobs.length) }, () =>
            new Promise<void>((done, fail) => {
                const worker = new Worker(fileURLToPath(import.meta.url));
                let current = 0;
                const more = () => {
                    if (next < jobs.length) worker.postMessage(jobs[(current = next++)]);
                    else void worker.terminate().then(() => done());
                };
                worker.on('message', (result: T) => {
                    results[current] = result;
                    more();
                });
                worker.on('error', fail);
                more();
            }),
        ),
    );
    return results;
}

/** Every track of the CDN's library, the owner's originals and the quiz theme; missing files are said and left out. */
async function library(base: string): Promise<string[]> {
    const manifest = (await (await fetch(`${base}/sound/manifest.json`)).json()) as Record<string, { music?: { file: string }[] }>;
    const ids = Object.entries(manifest).flatMap(([game, { music }]) => (music ?? []).map(({ file }) => `${game}/${file.replace(/\.mp3$/, '')}`));
    ids.push('custom/realm-of-sovereign-grimoire', 'custom/wayfarers-rest', 'original/night-town', 'original/sacred-shrine', 'feature/personality-quiz/quiz-music.mp3');
    return ids;
}

async function download(base: string, ids: readonly string[]): Promise<string[]> {
    const missing: string[] = [];
    const queue = ids.filter(id => !existsSync(fileOf(id)));
    await Promise.all(
        Array.from({ length: 8 }, async () => {
            for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
                const response = await fetch(`${base}/${musicTrackPath(id)}`);
                if (!response.ok) {
                    missing.push(id);
                    continue;
                }
                mkdirSync(dirname(fileOf(id)), { recursive: true });
                // Named once whole, so a run cut short never leaves half a file to measure.
                writeFileSync(`${fileOf(id)}.part`, Buffer.from(await response.arrayBuffer()));
                renameSync(`${fileOf(id)}.part`, fileOf(id));
            }
        }),
    );
    if (missing.length) console.warn(`Not on ${base}, left out: ${missing.join(', ')}`);
    return ids.filter(id => !missing.includes(id));
}

const seconds = (s: number): string => s.toFixed(3);

function table(all: readonly Measured[]): string {
    return [
        '// Generated by scripts/audio/measure-music-loops.ts from the CDN\'s files.',
        '// Do not edit: run `pnpm run measure:music-loops` after a track is added or replaced.',
        '',
        '/** Seconds into the file: the next pass is joined at the first, the playing one left at the second (`LoopPoint`). */',
        'export const MUSIC_LOOP_ROWS: Readonly<Record<string, readonly [startS: number, endS: number]>> = {',
        ...all.flatMap(({ id, splice }) => (splice ? [`    '${id}': [${seconds(splice.startS)}, ${seconds(splice.endS)}],`] : [])),
        '};',
        '',
        '/** Tracks that start over from the top: milliseconds before the file ends that the next pass starts, and its fade-in (`LoopSeam`). */',
        'export const MUSIC_SEAM_ROWS: Readonly<Record<string, readonly [leadMs: number, fadeInMs: number]>> = {',
        ...all.flatMap(({ id, tailS }) => (tailS === null ? [] : [`    '${id}': [${Math.round(tailS * 1000)}, ${HARD_ENDS[id] ?? 0}],`])),
        '};',
        '',
    ].join('\n');
}

function wasLike(m: Measured): string {
    if (m.loop?.shape === 'one pass and its overlap') return 'jumps back into the intro mid-phrase';
    if (m.id in HARD_ENDS) return 'starts over on a hard cut';
    if (m.loop) return `fades out (${m.endDb.toFixed(0)} dB), then the intro again`;
    return m.tailS !== null ? `sinks into ${m.tailS.toFixed(1)} s of quiet, then starts over` : 'starts over at once';
}

function report(all: readonly Measured[]): string {
    const count = (test: (m: Measured) => boolean) => all.filter(test).length;
    const left = all.filter(m => !newSeam(m));
    return [
        '# Music loop seams',
        '',
        'What every music track did at its loop point when the game looped the whole',
        'file, and where it loops now. Written by `pnpm run measure:music-loops`',
        '(`scripts/audio/measure-music-loops.ts`); how the seam is played is in',
        '[the music catalog](../design/music-catalog.md), "Loops".',
        '',
        `Measured: ${all.length} files. ${count(m => m.loop?.shape === 'two passes, then a fade')} hold two passes and a fade,`,
        `${count(m => m.loop?.shape === 'one pass and its overlap')} hold one pass and the start of the next, ${count(m => m.tailS !== null && !(m.id in HARD_ENDS))} are pieces with an ending`,
        `that sinks into quiet, ${count(m => m.id in HARD_ENDS)} start over on a hard cut, and ${left.length} are left as they are. ${count(m => !m.gapless)} of the ${all.length} have no`,
        'LAME header, so a player cannot trim the encoder\'s padding from them and a',
        'whole-file loop has that gap as well.',
        '',
        'Columns: the last second\'s level against the track\'s usual one; the silence',
        'across the old seam; where the playing pass is left and the next one joined;',
        'and how well the waveforms agree there (1 is identical; a console\'s sequencer',
        'and a long reverb both bring it down without the ear hearing a seam).',
        '',
        '| Track | Length | Looped whole | End level | Silence | Leaves at | Joins at | Agreement |',
        '|---|---:|---|---:|---:|---:|---:|---:|',
        ...all
            .filter(newSeam)
            .map(m => {
                const point = newSeam(m)!;
                return `| \`${m.id}\` | ${m.durationS.toFixed(1)} s | ${wasLike(m)} | ${m.endDb.toFixed(0)} dB | ${m.silenceMs.toFixed(0)} ms | ${seconds(point.endS)} | ${seconds(point.startS)} | ${m.splice ? m.splice.match.toFixed(2) : m.id in HARD_ENDS ? 'crossfade' : 'quiet end'} |`;
            }),
        '',
        '## Left as they are',
        '',
        ...left.map(m => `- \`${m.id}\` (${m.durationS.toFixed(1)} s): ${LEFT_ALONE[m.id] ?? 'no loop inside it and no quiet end'}.`),
        '',
        '## Open items',
        '',
        '- none (nothing left undone here: every track of the library is in the table',
        '  or in the list above with its reason)',
        '- none (no Safari on the box that measured this) The join was recorded and',
        '  measured in Chromium only; on an iPhone the fallback is the whole-file loop.',
        '',
    ].join('\n');
}

/** The listening pages: one that reads the clips beside it, one with the reported tracks inside it. */
function pages(all: readonly Measured[], dir: string): void {
    const page = (rows: readonly Measured[], source: (file: string) => string) =>
        `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Music loop seams</title>
<style>body{font:16px/1.5 system-ui;max-width:52rem;margin:2rem auto;padding:0 1rem;background:#fff;color:#111}section{border-top:1px solid #999;padding:.75rem 0}h2{font-size:1rem;margin:0}label{display:block;margin:.25rem 0}audio{display:block;width:100%}</style>
<h1>Music loop seams</h1><p>Each clip is 16 seconds. The seam is in the middle, at 0:08.</p>
${rows
    .map(m => {
        const file = m.id.replace(/\.mp3$/, '').replaceAll('/', '__');
        const point = newSeam(m)!;
        return `<section><h2>${REPORTED[m.id] ? `${REPORTED[m.id]}: ` : ''}${m.id}</h2><p>Before: ${wasLike(m)}. After: ${seconds(point.endS)} s to ${seconds(point.startS)} s.</p>${['before', 'after']
            .map(name => `<label>${name === 'before' ? 'Before' : 'After'}<audio controls preload="none" src="${source(`${file}.${name}.mp3`)}"></audio></label>`)
            .join('')}</section>`;
    })
    .join('\n')}</html>\n`;
    const changed = all.filter(newSeam);
    const reported = changed.filter(m => m.id in REPORTED);
    writeFileSync(join(dir, 'index.html'), page([...reported, ...changed.filter(m => !(m.id in REPORTED))], file => file));
    writeFileSync(join(dir, 'reported.html'), page(reported, file => `data:audio/mpeg;base64,${readFileSync(join(dir, file)).toString('base64')}`));
}

async function main(): Promise<void> {
    const args = process.argv.slice(2).filter(arg => arg !== '--');
    const only = args.includes('--only') ? new RegExp(args[args.indexOf('--only') + 1]) : null;
    const base = assetBase({ script: 'measure-music-loops' });
    const ids = await download(base, (await library(base)).filter(id => !only || only.test(id)));
    const all = await onWorkers<Measured>(ids.map(id => ({ measure: id })));
    if (only) {
        for (const m of all) {
            const point = newSeam(m);
            console.log(
                `${m.id}  ${m.durationS.toFixed(1)} s, ${wasLike(m)}`,
                m.loop ? `| length ${seconds(m.loop.lengthS)}, repeats from ${m.loop.fromS.toFixed(1)} to ${m.loop.untilS.toFixed(1)}, agreement ${m.loop.agreement.toFixed(2)}` : '| no loop',
                point ? `| ${seconds(point.endS)} → ${seconds(point.startS)}${m.splice ? `, match ${m.splice.match.toFixed(2)}` : ' (tail)'}` : '',
            );
        }
    } else {
        writeFileSync(TABLE, table(all));
        writeFileSync(REPORT, report(all));
        console.log(`${all.filter(newSeam).length} of ${all.length} tracks have a loop point: ${TABLE}, ${REPORT}`);
    }
    if (args.includes('--clips')) {
        const dir = recordsDir('captures', 'music-loops');
        mkdirSync(dir, { recursive: true });
        await onWorkers<null>(all.map(m => ({ clips: m, dir })));
        pages(all, dir);
        console.log(`Clips and listening pages: ${dir}`);
    }
}

if (!isMainThread) {
    parentPort!.on('message', (job: Job) => {
        void ('measure' in job ? measured(job.measure) : cutClips(job.clips, job.dir).then(() => null)).then(result => parentPort!.postMessage(result));
    });
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    await main();
}
