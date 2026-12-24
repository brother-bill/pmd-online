/**
 * Make the story's sounds for Acts 3 and 4 (ticket #6495, doc 70 §14 item
 * 18, doc 71 §15 items 10 and 18) and the café kitchen's (ticket #6477, doc
 * 45 §5.4, `kitchen-sfx.config.ts`): every row of `STORY_SOUND_BRIEFS`
 * generated with ElevenLabs (or, for the bell, cut from the public-domain
 * recording its row names, fetched and checked against its sha256),
 * mastered to its brief, encoded and checked into
 * `cdn-upload/<key>`, ready for the owner's upload.
 *
 *   generate-story-sound.ts                 every row whose config row is unshipped
 *   --only <id,id,...>                      just those rows (re-roll a take after an audition)
 *   --remaster                              master the takes already on disk, call nothing
 *   --source <id>=<file>                    master that recording instead (any row)
 *   --generate-sourced                      generate a sourced row instead of using its recording
 *   --format <output_format>                ElevenLabs' format, default mp3_44100_192
 *                                           (pcm_44100 needs a Pro plan; read as 16-bit mono)
 *   --out <dir>                             where the MP3s go, default cdn-upload/ (the
 *                                           asset pipeline's staging folder works too)
 *   --status                                HEAD every row's key on the CDN and say which
 *                                           rows can flip to `shipped: true`
 *   --audition <file>                       write one HTML page that plays each kitchen sound
 *                                           beside its owned candidates and its new take, at the
 *                                           game's volume (`kitchen-audition.ts`). It reads the
 *                                           takes this script already mastered into --out, makes
 *                                           nothing and needs no key. Goes with --out alone
 *
 * Env: ELEVENLABS_API_KEY (the owner's subscription; never committed, never
 * printed), PMD_STORY_SOUND_TAKES (where the raw takes are kept, default
 * `~/.cache/pmd-online-story-sound`: outside the repository, so a take is
 * never committed, and kept, so a remaster costs no credits),
 * ASSET_BASE_URL (what `--status` asks).
 *
 * Mastering (`StorySoundMaster`): every file becomes stereo 44.1 kHz, then
 *  - a loop gets ONE constant gain to `MASTER_TARGETS.loop` (the sea's
 *    -25 LUFS), nothing trimmed or faded, so the seam ElevenLabs' `loop`
 *    made stays where it is; the run prints the step across the seam
 *    against the loop's own largest steps, so a click is heard about before
 *    the upload;
 *  - a one-shot has its head trimmed to the first audible sample (the cue
 *    fires on its line), is cut to its brief's `maxSeconds` when it has one
 *    and runs longer (a fade over the last `CUT_FADE_SECONDS`, so the cut
 *    does not click), then gets one constant gain to -12 LUFS, held down so
 *    the true peak stays under -3 dBTP (the cutscene cues' loudness,
 *    `story-sound.config.ts`). A sound shorter than the 0.4 s window
 *    loudness is measured over is measured with silence after it.
 * A constant gain, never a limiter or a compressor: the file keeps its
 * shape. When the peak ceiling wins, the file ends quieter than the target
 * and the summary says by how much.
 *
 * Run (from apps/pmd-online, ffmpeg with libmp3lame on the PATH):
 *   ELEVENLABS_API_KEY=… pnpm run generate:story-sound
 *   pnpm run generate:story-sound -- --only bell     the bell from its recording: no key, no credits
 *   pnpm run generate:story-sound -- --status
 *   pnpm run generate:story-sound -- --audition ~/kitchen.html
 *
 * Then: audition (the owner hears every new kitchen sound beside the old one
 * before any of them ships), upload (the owner's step), flip each row to
 * `shipped: true`, and for a `sound/battle` key add it to `battle-sfx-keys.ts` and its
 * row to `public/asset-attribution/audio.json`.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AMBIENCE_TRACKS } from '../../src/app/core/services/ambience/ambience-registry.ts';
import { KITCHEN_SFX } from '../../src/app/features/restaurant/config/kitchen-sfx.config.ts';
import { STORY_SFX } from '../../src/app/features/story/config/story-sound.config.ts';
import { assetBase } from '../assets/asset-base.ts';
import { decode, encodeMp3, OUT_DIR } from './encode-mp3.ts';
import { writeAudition } from './kitchen-audition.ts';
import {
    STORY_SOUND_BRIEFS,
    type StorySoundBrief,
    type StorySoundMaster,
    type StorySoundRecording,
} from './story-sound-briefs.ts';

/** ElevenLabs' sound-effects endpoint and the model that can loop. */
export const ELEVENLABS_SOUND_URL = 'https://api.elevenlabs.io/v1/sound-generation';
export const ELEVENLABS_SOUND_MODEL = 'eleven_text_to_sound_v2';
const DEFAULT_FORMAT = 'mp3_44100_192';

/** The loudness each kind is mastered to, and the true peak it may not pass. */
export const MASTER_TARGETS: Readonly<
    Record<StorySoundMaster, { lufs: number; ceilingDbtp: number }>
> = {
    loop: { lufs: -25, ceilingDbtp: -1 },
    'one-shot': { lufs: -12, ceilingDbtp: -3 },
};

/** A one-shot's head is trimmed up to the first sample louder than this. */
export const AUDIBLE_DBFS = -50;

/** The rate every master is made at. */
const MASTER_RATE = 44_100;

/** The fade that ends a one-shot cut to its brief's `maxSeconds`. */
export const CUT_FADE_SECONDS = 0.05;

/** Above this, a loop's step across the seam is called out as a likely click. */
export const SEAM_CLICK_RATIO = 4;

/** Integrated loudness (LUFS) and true peak (dBTP) from ffmpeg's `ebur128=peak=true` summary. */
export interface Loudness {
    readonly integrated: number;
    readonly truePeak: number;
}

function readDb(text: string | undefined): number {
    if (text === undefined) return Number.NaN;
    return text === '-inf' ? -Infinity : Number(text);
}

/** Reads the LAST summary ffmpeg's `ebur128` printed (one per run). */
export function parseLoudness(stderr: string): Loudness {
    const summary = stderr.slice(stderr.lastIndexOf('Summary:'));
    const integrated = /I:\s+(-inf|-?\d+(?:\.\d+)?) LUFS/.exec(summary)?.[1];
    const truePeak = /True peak:\s+Peak:\s+(-inf|-?\d+(?:\.\d+)?) dBFS/.exec(summary)?.[1];
    return { integrated: readDb(integrated), truePeak: readDb(truePeak) };
}

/** The one constant gain (dB) that takes a file to its target, or as near as its ceiling lets it. */
export function masterGainDb(master: StorySoundMaster, loudness: Loudness): number {
    const { lufs, ceilingDbtp } = MASTER_TARGETS[master];
    return Math.min(lufs - loudness.integrated, ceilingDbtp - loudness.truePeak);
}

/** The first frame of interleaved samples on which any channel is louder than `thresholdDb`; 0 when none is. */
export function firstAudibleFrame(
    samples: Float32Array,
    channels: number,
    thresholdDb = AUDIBLE_DBFS,
): number {
    const threshold = 10 ** (thresholdDb / 20);
    for (let i = 0; i < samples.length; i++) {
        if (Math.abs(samples[i]) > threshold) return Math.floor(i / channels);
    }
    return 0;
}

/** How many frames a one-shot's cut keeps, or null when it is not cut (no maximum, or already short enough). */
export function cutFrames(frames: number, maxSeconds: number | undefined): number | null {
    if (maxSeconds === undefined) return null;
    const max = Math.round(maxSeconds * MASTER_RATE);
    return frames > max ? max : null;
}

/**
 * ffmpeg's filter for a one-shot of `frames` frames whose first audible one
 * is `head`: the head trimmed, then what is left cut to `maxSeconds` with a
 * short fade-out that reaches silence on the last frame. Null: nothing to do.
 */
export function oneShotFilter(head: number, frames: number, maxSeconds?: number): string | null {
    const keep = cutFrames(frames - head, maxSeconds);
    if (head === 0 && keep === null) return null;
    const end = keep === null ? '' : `:end_sample=${head + keep}`;
    const trim = `atrim=start_sample=${head}${end},asetpts=PTS-STARTPTS`;
    if (keep === null) return trim;
    const fade = Math.min(keep, Math.round(CUT_FADE_SECONDS * MASTER_RATE));
    return `${trim},afade=t=out:ss=${keep - fade}:ns=${fade}`;
}

/**
 * The step from a loop's last sample back to its first, against the 99th
 * percentile of the steps inside it: about 1 is seamless, well above
 * `SEAM_CLICK_RATIO` is a click on every wrap.
 */
export function seamStepRatio(mono: Float32Array): number {
    if (mono.length < 2) return 0;
    const steps = new Float32Array(mono.length - 1);
    for (let i = 1; i < mono.length; i++) steps[i - 1] = Math.abs(mono[i] - mono[i - 1]);
    steps.sort();
    const typical = steps[Math.floor(steps.length * 0.99)];
    const seam = Math.abs(mono[0] - mono[mono.length - 1]);
    return typical > 0 ? seam / typical : seam > 0 ? Infinity : 0;
}

/** The request one brief makes: ElevenLabs loops a loop itself (`loop`, v2 model only). */
export function soundRequest(
    brief: StorySoundBrief,
    format = DEFAULT_FORMAT,
): { url: string; body: Record<string, unknown> } {
    return {
        url: `${ELEVENLABS_SOUND_URL}?output_format=${encodeURIComponent(format)}`,
        body: {
            text: brief.prompt,
            duration_seconds: brief.seconds,
            model_id: ELEVENLABS_SOUND_MODEL,
            loop: brief.master === 'loop',
        },
    };
}

/** Whether a brief's config row still says `shipped: false`. A brief with no row is a broken table, not "unshipped". */
export function briefIsUnshipped(brief: StorySoundBrief): boolean {
    const ambience = AMBIENCE_TRACKS.find(track => track.id === brief.id);
    if (ambience) return !ambience.shipped;
    const rows: Readonly<Record<string, { shipped: boolean }>> = { ...STORY_SFX, ...KITCHEN_SFX };
    const sfx = rows[brief.id];
    if (sfx) return !sfx.shipped;
    throw new Error(
        `${brief.id}: no row in ambience-registry.ts, story-sound.config.ts or kitchen-sfx.config.ts`,
    );
}

interface Options {
    only: readonly string[] | null;
    remaster: boolean;
    sources: ReadonlyMap<string, string>;
    generateSourced: boolean;
    format: string;
    out: string;
    status: boolean;
    /** Where to write the kitchen's audition page, instead of making sounds. */
    audition: string | null;
}

/** A path from the command line: `~/` is the home folder even where the shell left it alone. */
function homePath(path: string): string {
    return resolve(path.replace(/^~(?=\/)/, homedir()));
}

export function parseArgs(argv: readonly string[]): Options {
    // `pnpm run generate:story-sound -- …` hands the separator on.
    const args = argv.filter(arg => arg !== '--');
    const options: Options = {
        only: null,
        remaster: false,
        sources: new Map(),
        generateSourced: false,
        format: DEFAULT_FORMAT,
        out: OUT_DIR,
        status: false,
        audition: null,
    };
    const sources = new Map<string, string>();
    const known = new Set(STORY_SOUND_BRIEFS.map(brief => brief.id));
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        const value = (): string => {
            const found = args[++i];
            if (!found) throw new Error(`${arg} needs a value`);
            return found;
        };
        if (arg === '--only')
            options.only = value()
                .split(',')
                .map(id => id.trim())
                .filter(Boolean);
        else if (arg === '--remaster') options.remaster = true;
        else if (arg === '--generate-sourced') options.generateSourced = true;
        else if (arg === '--status') options.status = true;
        else if (arg === '--format') options.format = value();
        else if (arg === '--out') options.out = resolve(value());
        else if (arg === '--audition') options.audition = homePath(value());
        else if (arg === '--source') {
            const [id, ...file] = value().split('=');
            if (!id || file.length === 0) throw new Error('--source takes <id>=<file>');
            sources.set(id, homePath(file.join('=')));
        } else throw new Error(`unknown argument ${arg}`);
    }
    const makes =
        options.only ||
        options.remaster ||
        options.generateSourced ||
        options.status ||
        sources.size > 0;
    if (options.audition !== null && makes) {
        throw new Error(
            '--audition writes the page from what is already made: it goes with --out alone',
        );
    }
    for (const id of [...(options.only ?? []), ...sources.keys()]) {
        if (!known.has(id)) throw new Error(`${id}: not a row of story-sound-briefs.ts`);
    }
    if (!/^(mp3|pcm)_\d+(_\d+)?$/.test(options.format))
        throw new Error(`--format ${options.format}: an ElevenLabs mp3_… or pcm_… format`);
    return { ...options, sources };
}

function takesDir(): string {
    return (
        process.env['PMD_STORY_SOUND_TAKES'] || join(homedir(), '.cache', 'pmd-online-story-sound')
    );
}

function takeFile(brief: StorySoundBrief, format: string): string {
    return join(takesDir(), `${brief.id}.${format.startsWith('pcm_') ? `${format}.pcm` : 'mp3'}`);
}

/** The raw take on disk for a brief, whichever format it was made in. */
function existingTake(brief: StorySoundBrief): { file: string; format: string } | null {
    const mp3 = join(takesDir(), `${brief.id}.mp3`);
    if (existsSync(mp3)) return { file: mp3, format: 'mp3' };
    for (const format of ['pcm_44100', 'pcm_48000', 'pcm_24000', 'pcm_22050', 'pcm_16000']) {
        const file = join(takesDir(), `${brief.id}.${format}.pcm`);
        if (existsSync(file)) return { file, format };
    }
    return null;
}

/** ffmpeg's arguments for a recording's excerpt: from its start, its length, the tail faded to silence. */
export function excerptArgs(
    recording: StorySoundRecording,
    input: string,
    output: string,
): string[] {
    const fadeAt = recording.seconds - recording.fadeOutSeconds;
    return [
        '-v',
        'error',
        '-y',
        '-ss',
        String(recording.startSeconds),
        '-t',
        String(recording.seconds),
        '-i',
        input,
        '-af',
        `afade=t=out:st=${fadeAt}:d=${recording.fadeOutSeconds}`,
        '-c:a',
        'pcm_f32le',
        output,
    ];
}

/** A sourced row's take: its recording, fetched once into the takes folder and checked, cut to its excerpt. */
async function recordingTake(
    brief: StorySoundBrief,
    recording: StorySoundRecording,
): Promise<string> {
    const extension = /\.(\w+)$/.exec(new URL(recording.url).pathname)?.[1] ?? 'audio';
    const source = join(takesDir(), `${brief.id}.source.${extension}`);
    if (!existsSync(source)) {
        console.error(`… ${brief.id}: fetching ${recording.page}`);
        const response = await fetch(recording.url, {
            headers: { 'user-agent': 'pmd-online-story-sound/1.0' },
        });
        if (!response.ok) throw new Error(`${recording.url}: HTTP ${response.status}`);
        mkdirSync(dirname(source), { recursive: true });
        writeFileSync(source, Buffer.from(await response.arrayBuffer()));
    }
    const sha256 = createHash('sha256').update(readFileSync(source)).digest('hex');
    if (sha256 !== recording.sha256) {
        throw new Error(
            `${source}: sha256 ${sha256}, the brief names ${recording.sha256} (delete it to fetch again, or update the brief)`,
        );
    }
    const excerpt = join(takesDir(), `${brief.id}.excerpt.wav`);
    ffmpeg(excerptArgs(recording, source, excerpt));
    return excerpt;
}

async function generateTake(
    brief: StorySoundBrief,
    format: string,
    apiKey: string,
): Promise<string> {
    const { url, body } = soundRequest(brief, format);
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'xi-api-key': apiKey, 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
    if (!response.ok) {
        const detail = (await response.text()).slice(0, 400);
        const hint =
            response.status === 403 && format.startsWith('pcm_')
                ? ' (PCM at that rate may need a higher plan: try --format mp3_44100_192)'
                : '';
        throw new Error(`ElevenLabs answered HTTP ${response.status}${hint}: ${detail}`);
    }
    const file = takeFile(brief, format);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    return file;
}

function ffmpeg(args: readonly string[]): string {
    return execFileSync('ffmpeg', ['-hide_banner', '-nostats', ...args], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 1 << 30,
    });
}

/**
 * `ebur128` measures loudness over 0.4 s windows and reads anything shorter
 * as -70 LUFS, so a short sound (a 0.25 s chop) is padded to one window.
 */
export const MEASURE_FILTER = 'apad=whole_dur=0.4,ebur128=peak=true';

function measure(file: string): Loudness {
    // ffmpeg prints the ebur128 summary on stderr.
    const run = spawnSync(
        'ffmpeg',
        ['-hide_banner', '-nostats', '-i', file, '-af', MEASURE_FILTER, '-f', 'null', '-'],
        {
            encoding: 'utf8',
            maxBuffer: 1 << 30,
        },
    );
    if (run.status !== 0)
        throw new Error(`ffmpeg could not measure ${file}: ${run.stderr.slice(-400)}`);
    return parseLoudness(run.stderr);
}

/** Interleaved float samples of a stereo WAV. */
function decodeStereo(file: string): Float32Array {
    const raw = execFileSync(
        'ffmpeg',
        ['-v', 'error', '-i', file, '-ac', '2', '-f', 'f32le', '-'],
        { maxBuffer: 1 << 30 },
    );
    return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
}

interface Mastered {
    readonly key: string;
    readonly line: string;
    readonly problems: readonly string[];
}

/** Take → stereo 44.1 kHz → (one-shot: head trimmed, cut to its maximum) → one gain → MP3, checked. */
export function master(
    brief: StorySoundBrief,
    take: { file: string; format: string },
    out: string,
): Mastered {
    const work = mkdtempSync(join(tmpdir(), 'story-sound-'));
    try {
        const wide = join(work, 'wide.wav');
        const pcm = /^pcm_(\d+)/.exec(take.format);
        const input = pcm
            ? ['-f', 's16le', '-ar', pcm[1], '-ac', '1', '-i', take.file]
            : ['-i', take.file];
        ffmpeg([
            '-v',
            'error',
            '-y',
            ...input,
            '-map_metadata',
            '-1',
            '-vn',
            '-ar',
            String(MASTER_RATE),
            '-ac',
            '2',
            '-c:a',
            'pcm_f32le',
            wide,
        ]);

        let shaped = wide;
        let trimmedMs = 0;
        let cut = false;
        if (brief.master === 'one-shot') {
            const samples = decodeStereo(wide);
            const frames = samples.length / 2;
            const head = firstAudibleFrame(samples, 2);
            const filter = oneShotFilter(head, frames, brief.maxSeconds);
            if (filter) {
                shaped = join(work, 'trimmed.wav');
                ffmpeg([
                    '-v',
                    'error',
                    '-y',
                    '-i',
                    wide,
                    '-af',
                    filter,
                    '-c:a',
                    'pcm_f32le',
                    shaped,
                ]);
                trimmedMs = Math.round((head / MASTER_RATE) * 1000);
                cut = cutFrames(frames - head, brief.maxSeconds) !== null;
            }
        }

        const before = measure(shaped);
        if (!Number.isFinite(before.integrated) || !Number.isFinite(before.truePeak)) {
            return {
                key: brief.key,
                line: '',
                problems: [`${brief.id}: silent or unmeasurable take (${before.integrated} LUFS)`],
            };
        }
        const gain = masterGainDb(brief.master, before);
        const mastered = join(work, 'master.wav');
        ffmpeg([
            '-v',
            'error',
            '-y',
            '-i',
            shaped,
            '-af',
            `volume=${gain.toFixed(2)}dB`,
            '-c:a',
            'pcm_f32le',
            mastered,
        ]);
        const after = measure(mastered);

        const output = join(out, brief.key);
        const encoded = encodeMp3(mastered, output);
        const problems = encoded.problems.map(problem => `${brief.key}: ${problem}`);
        const target = MASTER_TARGETS[brief.master];
        const short = target.lufs - after.integrated;
        const notes = [
            `${after.integrated.toFixed(1)} LUFS, ${after.truePeak.toFixed(1)} dBTP (gain ${
                gain >= 0 ? '+' : ''
            }${gain.toFixed(1)} dB)`,
            ...(short > 0.5
                ? [`${short.toFixed(1)} dB under ${target.lufs} LUFS: the peak ceiling held it`]
                : []),
            ...(trimmedMs ? [`head trimmed ${trimmedMs} ms`] : []),
            ...(cut ? [`cut to ${brief.maxSeconds} s`] : []),
        ];
        if (brief.master === 'loop') {
            const ratio = seamStepRatio(decode(output));
            notes.push(`seam step ${ratio.toFixed(1)}× the loop's own`);
            if (ratio > SEAM_CLICK_RATIO) notes.push('LISTEN AT THE SEAM: it may click');
        }
        return {
            key: brief.key,
            line: `${brief.key}  ${notes.join('; ')}; ${encoded.facts}`,
            problems,
        };
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
}

async function status(): Promise<void> {
    const base = assetBase({ script: 'generate-story-sound' });
    for (const brief of STORY_SOUND_BRIEFS) {
        const response = await fetch(`${base}/${brief.key}`, { method: 'HEAD' });
        const unshipped = briefIsUnshipped(brief);
        const state = response.ok
            ? unshipped
                ? 'ON THE CDN, row still unshipped: flip it'
                : 'shipped'
            : unshipped
            ? 'not uploaded'
            : 'ROW SAYS SHIPPED BUT THE CDN ANSWERS ' + response.status;
        console.log(`${brief.id.padEnd(22)} ${String(response.status).padEnd(4)} ${state}`);
    }
}

async function main(): Promise<void> {
    const options = parseArgs(process.argv.slice(2));
    if (options.status) return status();
    if (options.audition !== null) return writeAudition(options.audition, options.out);

    const briefs = STORY_SOUND_BRIEFS.filter(brief =>
        options.only ? options.only.includes(brief.id) : briefIsUnshipped(brief),
    );
    const apiKey = process.env['ELEVENLABS_API_KEY'] ?? '';
    const wantsGeneration = briefs.some(
        brief =>
            !options.remaster &&
            !options.sources.has(brief.id) &&
            !(brief.sourced && !options.generateSourced),
    );
    if (wantsGeneration && !apiKey) {
        throw new Error(
            "ELEVENLABS_API_KEY is not set: generation runs on the owner's ElevenLabs subscription (or use --remaster for takes already on disk)",
        );
    }

    const lines: string[] = [];
    const skipped: string[] = [];
    for (const brief of briefs) {
        try {
            let take: { file: string; format: string } | null;
            const recording = options.sources.get(brief.id);
            if (recording) {
                take = { file: recording, format: 'file' };
            } else if (brief.sourced && brief.recording && !options.generateSourced) {
                take = { file: await recordingTake(brief, brief.recording), format: 'file' };
            } else if (brief.sourced && !options.generateSourced) {
                skipped.push(
                    `${brief.id}: sourced; give its recording with --source ${brief.id}=<file>, or --generate-sourced`,
                );
                continue;
            } else if (options.remaster) {
                take = existingTake(brief);
                if (!take) {
                    skipped.push(`${brief.id}: no take in ${takesDir()} to remaster`);
                    continue;
                }
            } else {
                console.error(`… ${brief.id}: generating ${brief.seconds} s`);
                take = {
                    file: await generateTake(brief, options.format, apiKey),
                    format: options.format,
                };
            }
            const result = master(brief, take, options.out);
            if (result.problems.length) {
                for (const problem of result.problems) console.error(`✗ ${problem}`);
                process.exitCode = 1;
            } else {
                lines.push(result.line);
            }
        } catch (error) {
            console.error(
                `✗ ${brief.id}: ${error instanceof Error ? error.message : String(error)}`,
            );
            process.exitCode = 1;
        }
    }
    console.log(`${lines.length} sound(s) in ${options.out} (takes kept in ${takesDir()}):`);
    for (const line of lines) console.log(`  ${line}`);
    for (const line of skipped) console.log(`  skipped ${line}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    await main().catch((error: unknown) => {
        console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
    });
}
