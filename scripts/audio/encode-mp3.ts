/**
 * Encode a game sound to MP3, the one audio format the game ships (owner,
 * 2026-12-02). A new sound goes in as whatever file it was made as (WAV,
 * FLAC, Ogg, an ElevenLabs download) and comes out as the MP3 the owner
 * uploads; nothing in the game names any other format.
 *
 *   encode-mp3.ts <source file> <cdn key>.mp3 [<source file> <cdn key>.mp3 ...]
 *   encode-mp3.ts --from-cdn <cdn key>.mp3 [...]   the rip's own Ogg of that key
 *   encode-mp3.ts --from-cdn --keys <file>         a batch of keys, one per line
 *   --quality <0-9>                                LAME VBR quality, default 2
 *
 * Each MP3 is written to `cdn-upload/<key>`, the folder the owner uploads
 * from. The script never writes to the CDN: the upload is the owner's step.
 *
 * What it guarantees, and checks on every file it writes:
 *
 *  - ffmpeg's LAME (`libmp3lame`), VBR, the source's own rate and channels,
 *    no tags or cover art;
 *  - the Xing/LAME header (`-write_xing 1`), which records the encoder delay
 *    (576 samples, plus the decoder's 529) and the padding after the last
 *    sample. A decoder that reads it (Chromium's `decodeAudioData` and
 *    `<audio>`, ffmpeg) trims both, so the MP3 starts on the same sample as
 *    its source and is exactly as long. Without it every sound would start
 *    1,105 samples (25 ms at 44.1 kHz) late, and a loop would carry the
 *    padding as a gap. Measured on the 315 sounds converted on 2026-12-02:
 *    `cdn-upload/README.md`;
 *  - the check: the header is read back, both files are decoded with ffmpeg,
 *    and the MP3 must have the source's sample count and line up with it at
 *    a lag of 0 samples (the best cross-correlation within ±2,048 samples). A file
 *    that fails is reported and the run exits 1.
 *
 * Run (from apps/pmd-online, ffmpeg with libmp3lame on the PATH):
 *   pnpm run encode:mp3 -- ~/sfx/EVT_Graypatch_Reveal.wav sound/battle/EVT_Graypatch_Reveal.mp3
 * Env: ASSET_BASE_URL (the tree `--from-cdn` reads the Ogg from).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetBase } from '../assets/asset-base.ts';

const APP_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** `cdn-upload/`, the folder the owner uploads from. */
export const OUT_DIR = join(APP_ROOT, 'cdn-upload');

/** The encoder delay and end padding a Xing/LAME header records, in samples. */
export interface LameGapless {
    readonly delay: number;
    readonly padding: number;
}

/**
 * The gapless info in an MP3's first frame: the `Xing` (VBR) or `Info`
 * (CBR) tag, then the LAME extension, whose bytes 21-23 hold the encoder
 * delay and the padding as two 12-bit numbers. Null when there is no tag.
 */
export function lameGapless(bytes: Uint8Array): LameGapless | null {
    let at = 0;
    if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
        // ID3v2: a 10-byte header and a synchsafe size.
        at = 10 + ((bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9]);
    }
    while (at < bytes.length - 1 && !(bytes[at] === 0xff && (bytes[at + 1] & 0xe0) === 0xe0)) at++;
    const frame = new TextDecoder('latin1').decode(bytes.subarray(at, at + 200));
    const tag = Math.max(frame.indexOf('Xing'), frame.indexOf('Info'));
    if (tag < 0) return null;
    const lame = at + tag + 120;
    if (lame + 24 > bytes.length) return null;
    const delay = (bytes[lame + 21] << 4) | (bytes[lame + 22] >> 4);
    const padding = ((bytes[lame + 22] & 0x0f) << 8) | bytes[lame + 23];
    return { delay, padding };
}

/**
 * The lag (in samples, within ±`maxLag`) at which `b` best lines up with
 * `a`: the largest dot product. Not normalized per lag, so a lag that
 * overlaps one sample of a short blip cannot outscore the full overlap.
 */
export function bestLag(a: Float32Array, b: Float32Array, maxLag = 2048, window = 32_768): number {
    const n = Math.min(window, a.length);
    let best = -Infinity;
    let bestAt = 0;
    for (let lag = -maxLag; lag <= maxLag; lag++) {
        let dot = 0;
        for (let i = Math.max(0, -lag); i < n && i + lag < b.length; i++) dot += a[i] * b[i + lag];
        if (dot > best) {
            best = dot;
            bestAt = lag;
        }
    }
    return bestAt;
}

/** A file decoded by ffmpeg to mono float samples at its own rate (gapless info honored). */
export function decode(file: string): Float32Array {
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
    return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
}

/** What an encode wrote, and what its check found wrong (empty: none). */
export interface EncodeResult {
    readonly problems: readonly string[];
    /** Bytes, samples, the header's delay and padding, and the lag, on one line. */
    readonly facts: string;
}

/**
 * Encode `input` to the MP3 at `output` (its folder made as needed) and run
 * the check above on it: a Xing/LAME header, the source's sample count, a
 * lag of 0. `generate-story-sound.ts` runs its masters through this too.
 */
export function encodeMp3(input: string, output: string, quality = '2'): EncodeResult {
    mkdirSync(dirname(output), { recursive: true });
    execFileSync(
        'ffmpeg',
        ['-v', 'error', '-y', '-i', input, '-map_metadata', '-1', '-vn', '-c:a', 'libmp3lame', '-q:a', quality, '-write_xing', '1', output],
        { stdio: 'inherit' },
    );
    const gapless = lameGapless(readFileSync(output));
    const before = decode(input);
    const after = decode(output);
    const lag = bestLag(before, after);
    const problems = [
        ...(gapless ? [] : ['no Xing/LAME header: decoders cannot trim the encoder delay']),
        ...(after.length === before.length ? [] : [`${after.length} samples decoded, the source has ${before.length}`]),
        ...(lag === 0 ? [] : [`starts ${lag} samples off its source`]),
    ];
    const facts = `${statSync(output).size} bytes, ${after.length} samples, delay ${gapless?.delay ?? '?'} + padding ${gapless?.padding ?? '?'} in the header, lag ${lag}`;
    return { problems, facts };
}

interface Job {
    readonly source: string;
    readonly key: string;
}

function parseArgs(argv: readonly string[]): { jobs: Job[]; fromCdn: boolean; quality: string } {
    // `pnpm run encode:mp3 -- …` hands the separator on.
    const args = argv.filter(arg => arg !== '--');
    const flag = (name: string): boolean => {
        const at = args.indexOf(name);
        if (at >= 0) args.splice(at, 1);
        return at >= 0;
    };
    const value = (name: string): string | undefined => {
        const at = args.indexOf(name);
        if (at < 0) return undefined;
        const [, found] = args.splice(at, 2);
        if (!found) throw new Error(`${name} needs a value`);
        return found;
    };
    const quality = value('--quality') ?? '2';
    if (!/^[0-9]$/.test(quality)) throw new Error('--quality is LAME VBR quality, 0 (best) to 9');
    const fromCdn = flag('--from-cdn');
    const keysFile = value('--keys');
    const keys = keysFile
        ? readFileSync(keysFile, 'utf8').split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'))
        : [];
    const jobs: Job[] = [];
    if (fromCdn) {
        for (const key of [...args, ...keys]) jobs.push({ source: `${key.replace(/\.mp3$/, '')}.ogg`, key });
    } else {
        if (keysFile) throw new Error('--keys reads CDN keys, so it goes with --from-cdn');
        if (args.length === 0 || args.length % 2 !== 0) throw new Error('give pairs: <source file> <cdn key>.mp3');
        for (let i = 0; i < args.length; i += 2) jobs.push({ source: resolve(args[i]), key: args[i + 1] });
    }
    for (const { key } of jobs) {
        if (!/^[a-z0-9][\w./-]*\.mp3$/i.test(key) || key.includes('..')) throw new Error(`${key}: a CDN key ending in .mp3`);
    }
    return { jobs, fromCdn, quality };
}

async function main(): Promise<void> {
    const { jobs, fromCdn, quality } = parseArgs(process.argv.slice(2));
    const base = fromCdn ? assetBase({ script: 'encode-mp3' }) : '';
    // Downloads go in a folder of their own, never next to a script.
    const work = mkdtempSync(join(tmpdir(), 'encode-mp3-'));
    const lines: string[] = [];
    try {
        for (const { source, key } of jobs) {
            let input = source;
            if (fromCdn) {
                const response = await fetch(`${base}/${source}`);
                if (!response.ok) {
                    console.error(`✗ ${source}: HTTP ${response.status}, nothing written`);
                    process.exitCode = 1;
                    continue;
                }
                input = join(work, 'source.ogg');
                writeFileSync(input, Buffer.from(await response.arrayBuffer()));
            }
            const { problems, facts } = encodeMp3(input, join(OUT_DIR, key), quality);
            if (problems.length) {
                console.error(`✗ ${key}: ${problems.join('; ')} (${facts})`);
                process.exitCode = 1;
            } else {
                lines.push(`${key}  ${facts}`);
            }
        }
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
    console.log(`${lines.length} MP3(s) in ${OUT_DIR}:`);
    for (const line of lines) console.log(`  ${line}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
