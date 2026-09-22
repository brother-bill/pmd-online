#!/usr/bin/env node
/**
 * Turn `edit.json` into what ffmpeg needs — `stitch.sh` runs this, then
 * ffmpeg. Everything the edit decides is decided HERE, from the edit list;
 * the shell script only encodes.
 *
 *   node stitch-plan.mjs <capture-dir> <work-dir>
 *
 * Writes into <work-dir>:
 *   flipbook.ffconcat  the dungeon flip-book: every still, in registry order,
 *                      the non-held ones one after another and the held ones
 *                      at the end, each for its frame count
 *   subs.ass           every subtitle, `{placeholders}` filled from
 *                      capture/numbers.json (the registries at capture time)
 *   graph.txt          the filter graph: trim / crop / scale each clip,
 *                      concatenate, burn the subtitles, fade out
 *   inputs.txt         one ffmpeg input per line, in graph order
 *
 * It refuses an edit whose clips leave a gap, overlap, or do not add up to
 * `duration`, and a subtitle placeholder with no number behind it — a film
 * that says "{moves} moves" is worse than no film.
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

const numbersFile = join(captureDir, 'numbers.json');
if (!existsSync(numbersFile)) fail(`${numbersFile} is missing — run \`capture.mjs numbers\``);
const NUMBERS = JSON.parse(readFileSync(numbersFile, 'utf8'));

// ─── the timeline ────────────────────────────────────────────────────────

let cursor = 0;
for (const seg of EDIT.timeline) {
    if (frames(seg.at) !== frames(cursor)) {
        fail(`${seg.clip} starts at ${seg.at}s but the previous clip ends at ${cursor.toFixed(3)}s`);
    }
    if (seg.out <= seg.in) fail(`${seg.clip}: out (${seg.out}) must be after in (${seg.in})`);
    cursor = seg.at + (seg.out - seg.in);
}
if (frames(cursor) !== frames(EDIT.duration)) {
    fail(`the timeline runs ${cursor.toFixed(3)}s, the film is ${EDIT.duration}s`);
}

// ─── the flip-book ───────────────────────────────────────────────────────

const flip = EDIT.flipbook;
const flipSeg = EDIT.timeline.find(s => s.clip === flip.clip);
const stillsFile = join(captureDir, 'dungeons', 'stills.json');
if (!existsSync(stillsFile)) fail(`${stillsFile} is missing — run \`capture.mjs dungeons\``);
const stills = JSON.parse(readFileSync(stillsFile, 'utf8'));
if (stills.length !== NUMBERS.dungeons) {
    fail(`${stills.length} dungeon stills for ${NUMBERS.dungeons} dungeons — re-run \`capture.mjs dungeons\``);
}
const held = flip.hold.map(id => stills.find(s => s.id === id) ?? fail(`held dungeon "${id}" has no still`));
const order = [...stills.filter(s => !flip.hold.includes(s.id)).map(s => ({ ...s, n: flip.flipFrames }))];
for (const s of held) order.push({ ...s, n: flip.holdFrames, held: true });
const slot = frames(flipSeg.out - flipSeg.in);
const used = order.reduce((t, s) => t + s.n, 0);
if (used > slot) fail(`the flip-book needs ${used} frames and its slot is ${slot}`);
order[order.length - 1].n += slot - used; // the last held still takes the slack
const lines = ['ffconcat version 1.0'];
const flipSubs = [];
let f = 0;
for (const s of order) {
    lines.push(`file '${s.file.replace(/'/g, "'\\''")}'`, `duration ${(s.n / FPS).toFixed(6)}`);
    if (s.held && flip.nameSubtitles) {
        const at = flipSeg.at + f / FPS;
        flipSubs.push({ at, until: at + s.n / FPS, style: 'name', text: s.name });
    }
    f += s.n;
}
lines.push(`file '${order[order.length - 1].file.replace(/'/g, "'\\''")}'`);
writeFileSync(join(workDir, 'flipbook.ffconcat'), `${lines.join('\n')}\n`);

// ─── subtitles ───────────────────────────────────────────────────────────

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
// Title-safe is the inner 90% (192×108 px of margin at 1080p); every style
// keeps its text inside it. Colours are &HAABBGGRR.
const styles = [
    // name, size, primary, outline colour, back colour, border style, outline, shadow, alignment, marginL, marginR, marginV
    ['big', 118, '&H00FFFFFF', '&H00101828', '&H80000000', 1, 7, 3, 2, 192, 192, 150],
    ['name', 64, '&H0060D5FF', '&H00101828', '&H80000000', 1, 5, 2, 2, 192, 192, 130],
    ['line', 66, '&H00FFFFFF', '&H00101828', '&H80000000', 1, 5, 2, 1, 192, 192, 130],
    // a one-liner over a shot whose own dialog box owns the bottom of frame
    ['lineTop', 66, '&H00FFFFFF', '&H00101828', '&H80000000', 1, 5, 2, 7, 192, 192, 120],
    ['stats', 52, '&H00FFFFFF', '&HB0141C2C', '&HB0141C2C', 3, 14, 0, 8, 192, 192, 120],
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
            `Style: ${name},${font},${size},${primary},&H000000FF,${outline},${back},-1,0,0,0,100,100,1,0,${border},${ow},${shadow},${align},${ml},${mr},${mv},1`,
    ),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
];
const subs = [...EDIT.subtitles.map(s => ({ ...s, text: fill(s.text) })), ...flipSubs];
for (const s of subs) {
    if (!styles.some(([name]) => name === s.style)) fail(`unknown subtitle style "${s.style}"`);
    if (s.until > EDIT.duration + 1e-6) fail(`subtitle "${s.text}" runs past the end of the film`);
    const fade = s.style === 'name' ? '' : '{\\fad(140,160)}';
    ass.push(`Dialogue: ${s.style === 'stats' ? 1 : 0},${assTime(s.at)},${assTime(s.until)},${s.style},,0,0,0,,${fade}${s.text}`);
}
writeFileSync(join(workDir, 'subs.ass'), `${ass.join('\n')}\n`);

// ─── the graph ───────────────────────────────────────────────────────────

const inputs = [];
const chains = [];
for (const [i, seg] of EDIT.timeline.entries()) {
    const isFlip = seg.clip === flip.clip;
    const src = isFlip ? join(workDir, 'flipbook.ffconcat') : join(captureDir, `${seg.clip}.mp4`);
    if (!existsSync(src)) fail(`${src} is missing — run \`capture.mjs ${seg.clip.startsWith('mp-') ? 'multiplayer' : seg.clip}\``);
    inputs.push(isFlip ? `concat:${src}` : src);
    const crop = seg.crop ? `crop=${seg.crop.w}:${seg.crop.h}:${seg.crop.x}:${seg.crop.y},` : '';
    chains.push(
        `[${i}:v]fps=${FPS},trim=start=${seg.in}:end=${seg.out},setpts=PTS-STARTPTS,` +
            `${crop}scale=${W}:${H}:flags=neighbor,setsar=1,format=yuv420p[v${i}]`,
    );
}
const n = EDIT.timeline.length;
const assPath = join(workDir, 'subs.ass').replace(/([:\\'])/g, '\\$1');
const fontsDir = EDIT.font.dir.replace(/([:\\'])/g, '\\$1');
chains.push(
    `${EDIT.timeline.map((_, i) => `[v${i}]`).join('')}concat=n=${n}:v=1:a=0[cut]`,
    `[cut]subtitles=filename=${assPath}:fontsdir=${fontsDir},` +
        `fade=t=out:st=${EDIT.fade.start}:d=${EDIT.fade.duration},format=yuv420p[out]`,
);
writeFileSync(join(workDir, 'graph.txt'), `${chains.join(';\n')}\n`);
writeFileSync(join(workDir, 'inputs.txt'), `${inputs.join('\n')}\n`);

console.log(
    `stitch-plan: ${n} clips, ${order.length} dungeon stills (${held.length} held), ${subs.length} subtitles → ${workDir}`,
);
