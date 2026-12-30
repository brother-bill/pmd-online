/**
 * The story-sound run's table and its mastering math, offline (no
 * ElevenLabs): every story row of the two configs and every unshipped
 * kitchen row has a brief here, each prompt is the config brief's word for
 * word, and the gain, trim, cut and seam numbers do what
 * `generate-story-sound.ts` says. One test masters a file for real and is
 * skipped where there is no ffmpeg.
 * Run: `pnpm run test:dir scripts/audio/generate-story-sound.spec.ts` (or `test:dir scripts`).
 */
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { AMBIENCE_TRACKS } from '../../src/app/core/services/ambience/ambience-registry.ts';
import {
    KITCHEN_SFX,
    KITCHEN_SFX_GAP_MS,
} from '../../src/app/features/restaurant/config/kitchen-sfx.config.ts';
import { STORY_SFX } from '../../src/app/features/story/config/story-sound.config.ts';
import { battleSfxPath } from '../../src/app/shared/config/sfx-paths.config.ts';
import { decode } from './encode-mp3.ts';
import {
    briefIsUnshipped,
    CUT_FADE_SECONDS,
    excerptArgs,
    firstAudibleFrame,
    master,
    masterGainDb,
    MASTER_TARGETS,
    oneShotFilter,
    parseArgs,
    parseLoudness,
    seamStepRatio,
    soundRequest,
} from './generate-story-sound.ts';
import { STORY_SOUND_BRIEFS } from './story-sound-briefs.ts';

const APP_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const AMBIENCE_SOURCE = join(APP_ROOT, 'src/app/core/services/ambience/ambience-registry.ts');
const STORY_SFX_SOURCE = join(APP_ROOT, 'src/app/features/story/config/story-sound.config.ts');
const KITCHEN_SFX_SOURCE = join(
    APP_ROOT,
    'src/app/features/restaurant/config/kitchen-sfx.config.ts',
);

/** A source file's comments as one line of prose: the ` * ` margins gone, whitespace collapsed. */
function prose(file: string): string {
    return readFileSync(file, 'utf8')
        .split('\n')
        .map(line => line.replace(/^\s*(\*|\/\/)\s?/, ''))
        .join(' ')
        .replace(/\s+/g, ' ');
}

test('every story loop and one-shot has a brief, under the key its config row plays', () => {
    // Shipped or not: the files on the CDN were made from these briefs and
    // uploaded under their keys, so a row that drifted from its brief would
    // ask for a key nobody uploaded.
    const briefs = new Map(STORY_SOUND_BRIEFS.map(brief => [brief.id, brief]));
    for (const track of AMBIENCE_TRACKS) {
        // A bed of music alone asks for no key of its own
        if (track.file === undefined && track.music !== undefined) continue;
        const brief = briefs.get(track.id);
        if (!brief) {
            assert.ok(track.shipped, `${track.id} is unshipped and has no row in story-sound-briefs.ts`);
            continue;
        }
        assert.equal(brief.key, track.file, track.id);
        assert.equal(brief.master, 'loop', track.id);
    }
    for (const [id, row] of Object.entries(STORY_SFX)) {
        const brief = briefs.get(id);
        assert.ok(brief, `STORY_SFX.${id} has no row in story-sound-briefs.ts`);
        assert.equal(brief.key, battleSfxPath(row.key), id);
        assert.equal(brief.master, 'one-shot', id);
    }
});

test('every unshipped kitchen sound has a brief under its own key, and a kept one has none', () => {
    const briefs = new Map(STORY_SOUND_BRIEFS.map(brief => [brief.id, brief]));
    for (const [id, row] of Object.entries(KITCHEN_SFX)) {
        const brief = briefs.get(id);
        if (!brief) {
            assert.ok(row.shipped, `KITCHEN_SFX.${id} is unshipped and has no brief`);
            continue;
        }
        assert.equal(briefIsUnshipped(brief), !row.shipped, id);
        assert.equal(brief.key, battleSfxPath(row.key), id);
        assert.equal(brief.master, 'one-shot', id);
    }
    for (const kept of ['customerHappy', 'customerCross', 'doneness'])
        assert.equal(briefs.has(kept), false, kept);
    // A held chop repeats at the café's pace, so one must be over by the next.
    const chop = briefs.get('chop');
    assert.ok(chop?.maxSeconds && chop.maxSeconds * 1000 <= KITCHEN_SFX_GAP_MS);
    assert.equal(briefs.get('plateClink')?.maxSeconds, 0.4);
});

test('every brief belongs to a config row, once', () => {
    const ids = STORY_SOUND_BRIEFS.map(brief => brief.id);
    assert.equal(new Set(ids).size, ids.length, 'a brief id is listed twice');
    for (const brief of STORY_SOUND_BRIEFS)
        assert.doesNotThrow(() => briefIsUnshipped(brief), brief.id);
});

test("each prompt is its config brief's, word for word", () => {
    const ambience = prose(AMBIENCE_SOURCE);
    const story = prose(STORY_SFX_SOURCE);
    const kitchen = prose(KITCHEN_SFX_SOURCE);
    for (const brief of STORY_SOUND_BRIEFS) {
        const text =
            brief.master === 'loop' ? ambience : brief.id in KITCHEN_SFX ? kitchen : story;
        assert.ok(
            text.includes(`"${brief.prompt}"`),
            `${brief.id}: its prompt is not quoted in its config's brief`,
        );
    }
});

test("each length is one ElevenLabs takes, and a sourced row is the bell's alone", () => {
    for (const brief of STORY_SOUND_BRIEFS) {
        assert.ok(brief.seconds >= 0.5 && brief.seconds <= 30, `${brief.id}: ${brief.seconds} s`);
        assert.match(brief.key, /^sound\/(ambience|battle)\/[\w-]+\.mp3$/, brief.id);
    }
    assert.deepEqual(
        STORY_SOUND_BRIEFS.filter(brief => brief.sourced).map(brief => brief.id),
        ['bell'],
    );
});

test("the bell's recording is pinned, and its excerpt fades out inside itself", () => {
    const bell = STORY_SOUND_BRIEFS.find(brief => brief.id === 'bell');
    const recording = bell?.recording;
    assert.ok(recording, 'the bell names its recording');
    assert.match(recording.sha256, /^[0-9a-f]{64}$/);
    assert.match(recording.url, /^https:\/\//);
    assert.ok(recording.fadeOutSeconds > 0 && recording.fadeOutSeconds < recording.seconds);
    const args = excerptArgs(recording, 'in.ogg', 'out.wav');
    assert.deepEqual(args.slice(args.indexOf('-ss'), args.indexOf('-ss') + 4), [
        '-ss',
        String(recording.startSeconds),
        '-t',
        String(recording.seconds),
    ]);
    assert.ok(
        args.includes(
            `afade=t=out:st=${recording.seconds - recording.fadeOutSeconds}:d=${
                recording.fadeOutSeconds
            }`,
        ),
    );
    assert.equal(args.at(-1), 'out.wav');
});

test('a loop asks ElevenLabs to loop; a one-shot does not', () => {
    const loop = STORY_SOUND_BRIEFS.find(brief => brief.master === 'loop');
    const cue = STORY_SOUND_BRIEFS.find(brief => brief.master === 'one-shot');
    assert.ok(loop && cue);
    const loopRequest = soundRequest(loop);
    assert.equal(loopRequest.body['loop'], true);
    assert.equal(loopRequest.body['text'], loop.prompt);
    assert.equal(loopRequest.body['duration_seconds'], loop.seconds);
    assert.match(loopRequest.url, /\/v1\/sound-generation\?output_format=mp3_44100_192$/);
    assert.equal(soundRequest(cue, 'pcm_44100').body['loop'], false);
    assert.match(soundRequest(cue, 'pcm_44100').url, /output_format=pcm_44100$/);
});

test("reads integrated loudness and true peak from ebur128's summary", () => {
    const stderr = [
        '[Parsed_ebur128_0 @ 0x1] t: 1.0  TARGET:-23 LUFS    M: -30.1 S:-120.7     I: -30.1 LUFS',
        '[Parsed_ebur128_0 @ 0x1] Summary:',
        '',
        '  Integrated loudness:',
        '    I:         -25.3 LUFS',
        '    Threshold: -35.6 LUFS',
        '',
        '  True peak:',
        '    Peak:       -6.6 dBFS',
    ].join('\n');
    assert.deepEqual(parseLoudness(stderr), { integrated: -25.3, truePeak: -6.6 });
    const silent = 'Summary:\n    I:         -70.0 LUFS\n  True peak:\n    Peak:       -inf dBFS';
    assert.deepEqual(parseLoudness(silent), { integrated: -70, truePeak: -Infinity });
});

test('one constant gain: to the target, unless the true-peak ceiling is nearer', () => {
    // A quiet loop: room to spare under -1 dBTP.
    assert.equal(masterGainDb('loop', { integrated: -40, truePeak: -20 }), 15);
    // A peaky one-shot: -12 LUFS would put its peak at +1, so the ceiling wins.
    assert.equal(masterGainDb('one-shot', { integrated: -20, truePeak: -4 }), 1);
    assert.equal(
        masterGainDb('one-shot', { integrated: -20, truePeak: -4 }) + -4,
        MASTER_TARGETS['one-shot'].ceilingDbtp,
    );
    // A loud one comes down.
    assert.equal(masterGainDb('one-shot', { integrated: -6, truePeak: -10 }), -6);
});

test("a one-shot's head is trimmed to its first audible frame, on any channel", () => {
    const stereo = new Float32Array([0, 0, 0.001, 0, 0, 0.2, 0.5, 0.5]);
    assert.equal(firstAudibleFrame(stereo, 2), 2);
    assert.equal(firstAudibleFrame(new Float32Array(8), 2), 0);
});

test('a one-shot over its maximum is cut there after the head trim, fading to silence on its last frame', () => {
    // 0.5 s with a 100-frame head: 0.25 s is kept from the first audible frame on.
    assert.equal(
        oneShotFilter(100, 22_050, 0.25),
        'atrim=start_sample=100:end_sample=11125,asetpts=PTS-STARTPTS,afade=t=out:ss=8820:ns=2205',
    );
    assert.equal(2205 / 44_100, CUT_FADE_SECONDS);
    // Short enough once its head is off, or no maximum: only the trim, and no fade.
    assert.equal(
        oneShotFilter(100, 11_125, 0.25),
        'atrim=start_sample=100,asetpts=PTS-STARTPTS',
    );
    assert.equal(oneShotFilter(100, 22_050), 'atrim=start_sample=100,asetpts=PTS-STARTPTS');
    assert.equal(oneShotFilter(0, 22_050), null);
});

test(
    "a mastered take is no longer than its brief's maximum, and a short one is still measured",
    { skip: spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg here' },
    () => {
        const brief = STORY_SOUND_BRIEFS.find(each => each.id === 'chop');
        assert.ok(brief);
        const work = mkdtempSync(join(tmpdir(), 'story-sound-spec-'));
        try {
            // 0.5 s of 16-bit mono: 50 ms of silence, then a tone.
            const pcm = new Int16Array(22_050);
            for (let i = 2205; i < pcm.length; i++) pcm[i] = 8000 * Math.sin(i / 10);
            const file = join(work, 'take.pcm');
            writeFileSync(file, pcm);
            const result = master(brief, { file, format: 'pcm_44100' }, work);
            assert.deepEqual(result.problems, []);
            assert.match(result.line, /cut to 0\.25 s/);
            const mastered = decode(join(work, brief.key));
            assert.equal(mastered.length, 0.25 * 44_100);
            assert.ok(Math.abs(mastered[mastered.length - 1]) < 0.01, 'the cut ends in silence');
            // Under 0.4 s ffmpeg alone reads -70 LUFS, and the gain would run to the ceiling.
            const lufs = Number(/(-?[\d.]+) LUFS/.exec(result.line)?.[1]);
            assert.ok(Math.abs(lufs - MASTER_TARGETS['one-shot'].lufs) < 0.5, `${lufs} LUFS`);
        } finally {
            rmSync(work, { recursive: true, force: true });
        }
    },
);

test('the seam check tells a seamless loop from one that clicks', () => {
    const n = 44_100;
    const seamless = new Float32Array(n);
    for (let i = 0; i < n; i++) seamless[i] = Math.sin((2 * Math.PI * 100 * i) / n);
    assert.ok(seamStepRatio(seamless) < 1.5);
    const clicks = new Float32Array(n);
    for (let i = 0; i < n; i++) clicks[i] = 0.5 * Math.sin((2 * Math.PI * 100.25 * i) / n);
    assert.ok(seamStepRatio(clicks) > 4);
});

test('arguments: a sourced recording, a re-roll, and a row that does not exist', () => {
    const options = parseArgs([
        '--',
        '--only',
        'bell,lampCatch',
        '--source',
        'bell=/tmp/hand-bell.wav',
        '--remaster',
    ]);
    assert.deepEqual(options.only, ['bell', 'lampCatch']);
    assert.equal(options.sources.get('bell'), '/tmp/hand-bell.wav');
    assert.equal(options.remaster, true);
    assert.throws(() => parseArgs(['--only', 'churchBell']), /not a row/);
    assert.throws(() => parseArgs(['--format', 'wav']), /--format/);
    assert.equal(options.audition, null);
    assert.equal(parseArgs(['--audition', '/tmp/kitchen.html']).audition, '/tmp/kitchen.html');
    assert.throws(() => parseArgs(['--audition']), /needs a value/);
    assert.throws(() => parseArgs(['--audition', 'a.html', '--only', 'chop']), /--out alone/);
});
