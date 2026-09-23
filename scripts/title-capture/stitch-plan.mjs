#!/usr/bin/env node
/**
 * Turn `edit.json` into what ffmpeg needs — `stitch.sh` runs this, then
 * ffmpeg. Everything the edit decides is decided HERE, from the edit list;
 * the shell script only encodes.
 *
 *   node stitch-plan.mjs <capture-dir> <work-dir>
 *
 * Writes into <work-dir>:
 *   subs.ass     the few words the film still says (the MULTIPLAYER title,
 *                growing shot by shot), `{placeholders}` filled from
 *                capture/numbers.json
 *   graph.txt    the filter graph: trim / crop / zoom / scale each clip,
 *                join them with the transition each one asks for, burn the
 *                title, fade to white
 *   inputs.txt   one ffmpeg input per line, in graph order
 *   plan.json    the resolved timeline (where every clip lands, the film's
 *                length, the poster frame) for stitch.sh and for humans
 *
 * ## Transitions
 *
 * The first cut of this film was hard cuts only, and a 104-still flip-book
 * at one frame each. Watched at full size that reads as a strobe: the eye
 * needs a beat to know what it is looking at, and a cut every 0.4 s never
 * gives it one. So every clip now names how it hands over to the next —
 * `xfade` (a crossfade, for two views of one world), `dip` (out through
 * black and back, for a change of place) or `cut` — and the planner works
 * out where each clip lands from the clip lengths and the overlaps, rather
 * than asking the edit to keep a column of start times in sync by hand.
 *
 * The two rules the edit list enforces, because the review that produced it
 * was about pacing: no clip may be shown for under `minSeconds` (2 s, or the
 * clip's own `minSeconds` for a one-second boss roar), and the total must
 * match `duration` to the frame — the film is as long as its song, so the
 * last frame is the song's last sample.
 *
 * ## The ending
 *
 * The picture fades to white over `ending.seconds`; the song is NOT faded
 * with it. The song resolves on its own (its last chord rings out inside the
 * white), so the sound only gets `song.fadeOut` at the very end — a few
 * hundred ms that take whatever residue is left to zero so the file cannot
 * click — and never a fade longer than the white itself.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const [captureDir, workDir] = process.argv.slice(2).map(p => resolve(p));
if (!captureDir || !workDir) {
    console.error('usage: node stitch-plan.mjs <capture-dir> <work-dir>');
    process.exit(2);
}
mkdirSync(workDir, { recursive: true });

const EDIT = JSON.parse(readFileSync(join(HERE, 'edit.json'), 'utf8'));
const FPS = EDIT.fps;
const W = EDIT.width;
const H = EDIT.height;
const fail = msg => {
    console.error(`stitch-plan: ${msg}`);
    process.exit(1);
};
const frames = s => Math.round(s * FPS);
const secs = n => n / FPS;

const numbersFile = join(captureDir, 'numbers.json');
if (!existsSync(numbersFile)) fail(`${numbersFile} is missing — run \`capture.mjs numbers\``);
const NUMBERS = JSON.parse(readFileSync(numbersFile, 'utf8'));

// ─── the timeline ────────────────────────────────────────────────────────
//
// Every length is held in whole frames from here on: xfade offsets are in
// seconds but ffmpeg rounds them to frames, and a plan that adds up in
// floating point and not in frames is how a film ends one frame short of its
// song.

const TRANSITIONS = { xfade: 'fade', dip: 'fadeblack', dipwhite: 'fadewhite', cut: 'fade' };
const minFrames = seg => frames(seg.minSeconds ?? EDIT.minSeconds ?? 2);

const plan = [];
let cursor = 0; // frame where the current clip starts
for (const [i, seg] of EDIT.timeline.entries()) {
    if (seg.out <= seg.in) fail(`${seg.clip}: out (${seg.out}) must be after in (${seg.in})`);
    const len = frames(seg.out - seg.in);
    if (len < minFrames(seg)) {
        fail(`${seg.clip} is on screen for ${secs(len).toFixed(2)}s; the pacing rule is ${secs(minFrames(seg))}s`);
    }
    const last = i === EDIT.timeline.length - 1;
    const t = seg.transition ?? { type: 'cut' };
    if (!(t.type in TRANSITIONS)) fail(`${seg.clip}: unknown transition "${t.type}"`);
    if (last && seg.transition) fail(`${seg.clip} is the last clip; the film's own ending is \`ending\`, not a transition`);
    // A cut is a one-frame crossfade: same filter chain, no visible blend.
    const overlap = last ? 0 : t.type === 'cut' ? 1 : frames(t.duration ?? EDIT.transitionSeconds ?? 0.5);
    if (!last && overlap >= len) fail(`${seg.clip}: its ${secs(overlap)}s transition is longer than the clip`);
    plan.push({ ...seg, index: i, len, at: cursor, overlap, kind: TRANSITIONS[t.type] });
    cursor += len - overlap;
}
const total = cursor;
if (total !== frames(EDIT.duration)) {
    fail(`the timeline runs ${secs(total).toFixed(3)}s, the film is ${EDIT.duration}s (adjust the last clip's out)`);
}
// The clip that a film-time second falls in, for placing the words.
const clipAt = name => plan.find(p => p.clip === name) ?? fail(`no clip "${name}" in the timeline`);

// ─── the words ───────────────────────────────────────────────────────────
//
// One line per shot, all the same word, each larger than the last. ASS can
// scale text over time (`\t` with `\fscx`/`\fscy`), so the growth happens
// inside the shot as well as between shots — by the boss it is comically
// large, which is the point: multiplayer is the headline.

const fill = text =>
    text.replace(/\{(\w+)\}/g, (_, key) => {
        const v = NUMBERS[key];
        if (typeof v !== 'number') fail(`subtitle placeholder {${key}} has no number in numbers.json`);
        return v.toLocaleString('en');
    });
const assTime = t => {
    const cs = Math.round(t * 100);
    const h = Math.floor(cs / 360000);
    const m = Math.floor((cs % 360000) / 6000);
    const s = Math.floor((cs % 6000) / 100);
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};
const font = EDIT.font.name;
// Colours are &HAABBGGRR. Title-safe is the inner 90 % of the frame.
const styles = [
    // name, size, primary, outline colour, back colour, border style, outline, shadow, alignment, marginL, marginR, marginV
    ['title', 110, '&H00FFFFFF', '&H00101828', '&H60000000', 1, 8, 4, 8, 96, 96, 84],
];
const ass = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...styles.map(
        ([name, size, primary, outline, back, border, ow, shadow, align, ml, mr, mv]) =>
            `Style: ${name},${font},${size},${primary},&H000000FF,${outline},${back},-1,0,0,0,100,100,2,0,${border},${ow},${shadow},${align},${ml},${mr},${mv},1`,
    ),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
];
let words = 0;
for (const w of EDIT.words ?? []) {
    const p = clipAt(w.clip);
    // Shown for the part of the clip that is fully on screen: after the
    // transition in, until the transition out begins.
    const prev = plan[p.index - 1];
    const start = secs(p.at + (prev ? prev.overlap : 0)) + (w.delay ?? 0);
    const end = secs(p.at + p.len - p.overlap);
    if (end <= start) fail(`the word on ${w.clip} has no time on screen`);
    const ms = Math.round((end - start) * 1000);
    const from = Math.round(w.scale.from * 100);
    const to = Math.round(w.scale.to * 100);
    // \an5 pins the anchor at the frame's centre so the word grows around
    // its middle rather than down from a top margin.
    const tags =
        `{\\an5\\pos(${Math.round(W / 2)},${Math.round(H * (w.y ?? 0.5))})` +
        `\\fscx${from}\\fscy${from}\\t(0,${ms},\\fscx${to}\\fscy${to})\\fad(160,120)}`;
    ass.push(`Dialogue: 0,${assTime(start)},${assTime(end)},title,,0,0,0,,${tags}${fill(w.text)}`);
    words += 1;
}
writeFileSync(join(workDir, 'subs.ass'), `${ass.join('\n')}\n`);

// ─── the graph ───────────────────────────────────────────────────────────

const inputs = [];
const chains = [];
for (const p of plan) {
    const src = join(captureDir, `${p.clip}.mp4`);
    if (!existsSync(src)) {
        const beat = p.clip.startsWith('mp-') ? 'multiplayer' : p.clip.replace(/-.*$/, '');
        fail(`${src} is missing — run \`capture.mjs ${beat}\``);
    }
    inputs.push(src);
    const crop = p.crop ? `crop=${p.crop.w}:${p.crop.h}:${p.crop.x}:${p.crop.y},` : '';
    // A slow push-in done here, on the finished frames, rather than in the
    // engine: a Phaser zoom that changes every frame re-snaps every pixel-art
    // edge to a new device pixel, and at 1080p that shimmers. zoompan scales
    // with a real filter and the edges stay put.
    const zoom = p.zoom
        ? `zoompan=z='${p.zoom.from}+(${p.zoom.to}-${p.zoom.from})*on/${p.len}'` +
          `:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=${FPS},`
        : '';
    // Every clip leaves this chain with the SAME rate, timebase, size, SAR
    // and pixel format — xfade refuses two inputs that differ in any of
    // them, and zoompan hands back its own timebase, so the normalisation
    // comes last, after it.
    chains.push(
        `[${p.index}:v]fps=${FPS},trim=start=${p.in}:end=${p.out},setpts=PTS-STARTPTS,` +
            `${crop}scale=${W}:${H}:flags=neighbor,${zoom}` +
            `settb=AVTB,fps=${FPS},setsar=1,format=yuv420p[v${p.index}]`,
    );
}
// Join: [v0][v1]xfade → [x1]; [x1][v2]xfade → [x2]; …  The offset is where in
// the running film the transition starts: the joined length so far, minus
// this transition's own overlap.
let joined = `[v0]`;
let joinedLen = plan[0].len;
for (let i = 1; i < plan.length; i += 1) {
    const prev = plan[i - 1];
    const offset = secs(joinedLen - prev.overlap);
    const out = i === plan.length - 1 ? '[cut]' : `[x${i}]`;
    chains.push(
        `${joined}[v${i}]xfade=transition=${prev.kind}:duration=${secs(prev.overlap).toFixed(4)}:offset=${offset.toFixed(4)}${out}`,
    );
    joined = out;
    joinedLen += plan[i].len - prev.overlap;
}
if (plan.length === 1) chains.push(`[v0]copy[cut]`);
const assPath = join(workDir, 'subs.ass').replace(/([:\\'])/g, '\\$1');
const fontsDir = EDIT.font.dir.replace(/([:\\'])/g, '\\$1');
const ending = EDIT.ending;
const endStart = secs(total) - ending.seconds;
if (!(endStart > 0)) fail(`ending.seconds (${ending.seconds}) is not shorter than the film`);
const songFadeOut = EDIT.song.fadeOut ?? 0;
if (songFadeOut < 0 || songFadeOut > ending.seconds) {
    fail(`song.fadeOut (${songFadeOut}s) must be between 0 and ending.seconds (${ending.seconds}s)`);
}
chains.push(
    `[cut]subtitles=filename=${assPath}:fontsdir=${fontsDir},` +
        `fade=t=out:st=${endStart.toFixed(3)}:d=${ending.seconds}:color=${ending.color},format=yuv420p[out]`,
);
writeFileSync(join(workDir, 'graph.txt'), `${chains.join(';\n')}\n`);
writeFileSync(join(workDir, 'inputs.txt'), `${inputs.join('\n')}\n`);
writeFileSync(
    join(workDir, 'plan.json'),
    `${JSON.stringify(
        {
            duration: secs(total),
            endingStart: endStart,
            songFadeOutStart: secs(total) - songFadeOut,
            songFadeOut,
            poster: EDIT.poster,
            clips: plan.map(p => ({
                clip: p.clip,
                at: secs(p.at),
                seconds: secs(p.len),
                then: p.overlap ? `${p.kind} ${secs(p.overlap)}s` : 'end',
            })),
        },
        null,
        2,
    )}\n`,
);

console.log(
    `stitch-plan: ${plan.length} clips, ${secs(total)}s, ${words} word(s), ` +
        `${ending.color} from ${endStart.toFixed(2)}s, song fades from ${(secs(total) - songFadeOut).toFixed(2)}s → ${workDir}`,
);
// The film's contract, which `src/app/shared/config/title-intro-edit.spec.ts`
// holds this file to: the length is `TITLE_INTRO_SECONDS` and the song is
// `INTRO_BGM` (both in the app's config), and the ending is white because the
// title screen fades in from white. Printed so the numbers a human reads here
// are the ones the spec guards.
console.log(
    `  contract: ${EDIT.duration}s (TITLE_INTRO_SECONDS), song ${EDIT.song.url} (INTRO_BGM), ` +
        `ends in ${ending.color} — title-intro-edit.spec.ts fails if these drift`,
);
for (const p of plan) {
    console.log(`  ${secs(p.at).toFixed(2).padStart(6)}s  ${p.clip.padEnd(14)} ${secs(p.len).toFixed(2)}s  ${p.overlap ? `${p.kind} ${secs(p.overlap)}s` : ''}`);
}
