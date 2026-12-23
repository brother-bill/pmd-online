/* global process, console, document, getComputedStyle -- a Node CLI script and its page callbacks; docs/reference gets no globals from the lint config */
// The "YOU" marker on the REAL map: the running game, the Set Out dialog's
// Map view, at the sizes players get. It answers two questions:
//
//   fit       at every region, which of the four angles have room for the
//             arrow and the word, in every language: on the painting, off the
//             name plate, off every ring and request pin? Written to
//             fit-report.txt.
//   pictures  what each arrow looks like there:
//             preview-<screen>.png            the three arrows (rows) at the
//                                             four angles (columns)
//             preview-<screen>-<arrow>.png    one arrow at the four angles over
//                                             forest, sea, snow and void, then
//                                             TÚ and きみ; a dimmed cell is an
//                                             angle with no room at that region
//             preview-map-<screen>-<arrow>.png  the whole map
//             nod-<screen>.gif                the two frames, laid out as
//                                             preview-<screen>.png
//
//   pnpm run e2e:build && pnpm run e2e:serve      (from the app root, once)
//   node on-map.mjs [--url http://127.0.0.1:4201] [--arrows <dir>] [--out <dir>]
//
// One browser, the three screens side by side, about a minute; needs
// ImageMagick's `convert`. The word is real text in the game's own font, the
// arrows are `variants/<id>.png`. Exits 1 when a region has no angle that fits.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { bootToHub, openGateMap } from '@singularity/pmd-capture/automation';
import { readPng } from '../../pipeline/png.mjs';
import { ANGLES, TIP_AT, VARIANTS, WORD } from './variants.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const option = (name, fallback) => {
    const at = process.argv.indexOf(`--${name}`);
    return at > 0 ? process.argv[at + 1] : fallback;
};
const baseURL = option('url', 'http://127.0.0.1:4201');
const arrowsFrom = resolve(option('arrows', resolve(here, 'variants')));
const out = resolve(option('out', here));
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];

const SCREENS = [
    { id: 'desktop', width: 1920, height: 1080, density: 1, whole: true },
    { id: 'phone-landscape', width: 844, height: 390, density: 3 },
    { id: 'phone-upright', width: 390, height: 844, density: 3, whole: true },
];
/** Where preview-<screen>.png and the nod are taken: all four angles have room there, on every screen. */
const OVERVIEW = { node: 'the-sunless-span', lang: 'en', state: 'open' };
/**
 * The rows of preview-<screen>-<arrow>.png: English over each ground, then the
 * other languages. A player only ever stands on an open or a cleared region,
 * so each is shown as one of the two, in the game's own ring art.
 */
const ROWS = [
    { node: 'the-hometown-wilds', lang: 'en', state: 'open' }, // forest
    { node: 'the-riftfall-isles', lang: 'en', state: 'cleared' }, // sea and sky
    { node: 'the-northern-reach', lang: 'en', state: 'open' }, // snow, and a plate above the ring
    { node: 'the-worlds-edge', lang: 'en', state: 'cleared' }, // void
    { ...OVERVIEW, lang: 'es', state: 'cleared' },
    { ...OVERVIEW, lang: 'ja' },
];

/** Each drawing as the page needs it: the sheet, and frame 1's solid pixels to measure with. */
const arrows = Object.fromEntries(
    VARIANTS.map(({ id, tip }) => {
        const path = resolve(arrowsFrom, `${id}.png`);
        const sheet = readPng(path);
        const ink = [];
        for (let y = 0; y < 32; y++) for (let x = 0; x < 24; x++) if (sheet.data[(y * sheet.width + x) * 4 + 3]) ink.push([x, y]);
        return [id, { tip, ink, url: `data:image/png;base64,${readFileSync(path).toString('base64')}` }];
    }),
);

/**
 * Runs in the page. Puts the marker on one region (`node`; null = measure
 * them all, one at a time) at one angle, and reports what it touches.
 */
function place({ arrow, angle, text, word, tipAt, node, state }) {
    const map = document.querySelector('app-set-out-dialog app-gate-map');
    const stage = map.querySelector('.stage');
    const markers = [...map.querySelectorAll('.marker')];
    const slots = [...map.querySelectorAll('.node-slot')];
    const box = el => el.getBoundingClientRect();
    const has = (b, [x, y], pad = 0.5) => x > b.left + pad && x < b.right - pad && y > b.top + pad && y < b.bottom - pad;
    const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    const within = (a, b) => a.left >= b.left && a.top >= b.top && a.right <= b.right && a.bottom <= b.bottom;
    map.querySelectorAll('.you-marker').forEach(el => el.remove());
    // Only the current region's plate shows, as in the game with the cursor on it.
    map.querySelectorAll('.node-label').forEach(el => (el.style.visibility = 'hidden'));
    // The game's own marker, since 2026-12-22 the picked arrow and its word.
    map.querySelectorAll('.here, .you').forEach(el => (el.style.display = 'none'));

    // Put every region back as the save has it, then dress the asked one.
    markers.forEach(el => {
        el.dataset.saved ??= `${el.className}|${el.style.getPropertyValue('--frame-row')}`;
        const [name, row] = el.dataset.saved.split('|');
        el.className = name;
        el.style.setProperty('--frame-row', row);
        if (!state || el.dataset.node !== node) return;
        el.className = name.replace(/marker-(shut|open|cleared)/, `marker-${state}`);
        el.style.setProperty('--frame-row', state === 'cleared' ? '2' : '1');
    });

    const land = box(stage);
    const pins = [...map.querySelectorAll('.pin')].map(box);
    const rad = (angle.turn * Math.PI) / 180;
    const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
    // Where the tip touches: the middle of its pixel, at its lower edge.
    const [tx, ty] = [arrow.tip[0] + 0.5, arrow.tip[1] + 1];

    const put = i => {
        const marker = markers[i];
        const plate = slots[i].querySelector('.node-label');
        plate.style.visibility = 'visible';
        const plateBox = box(plate);
        const ring = box(marker);
        const px = ring.width / 120; // one stage px, in screen px
        const center = [(ring.left + ring.right) / 2, (ring.top + ring.bottom) / 2];
        // The drawing's pixels on the screen, with the tip `at` stage px from the ring's center.
        const inkAt = at =>
            arrow.ink.map(([x, y]) => {
                const [dx, dy] = [(x + 0.5 - tx) * 3, (y + 0.5 - ty) * 3];
                return [
                    center[0] + (angle.from[0] * at + dx * cos - dy * sin) * px,
                    center[1] + (angle.from[1] * at + dx * sin + dy * cos) * px,
                ];
            });
        // The plate keeps its place, and the arrow moves out until it clears it.
        let at = tipAt;
        while (at < angle.reach && inkAt(at).some(p => has(plateBox, p, -2 * px))) at += 2;
        const points = inkAt(at);

        const [nx, ny] = [parseFloat(marker.style.left), parseFloat(marker.style.top)];
        const art = document.createElement('span');
        art.className = 'you-marker';
        art.style.cssText = `position:absolute;left:${nx + angle.from[0] * at - tx * 3}px;top:${ny + angle.from[1] * at - ty * 3}px;width:72px;height:96px;image-rendering:pixelated;background:url(${arrow.url}) 0 0 / 144px 96px no-repeat;transform-origin:${tx * 3}px ${ty * 3}px;transform:rotate(${angle.turn}deg)`;
        stage.append(art);

        const xs = points.map(p => p[0]);
        const ys = points.map(p => p[1]);
        const half = 1.5 * px;
        const ink = { left: Math.min(...xs) - half, right: Math.max(...xs) + half, top: Math.min(...ys) - half, bottom: Math.max(...ys) + half };
        // The tail: the end of the drawing farthest from its tip.
        const tailRow = Math.min(...arrow.ink.map(([, y]) => y));
        const tail = points.filter((_, p) => arrow.ink[p][1] <= tailRow + 2);
        const [tailX, tailY] = [0, 1].map(axis => tail.reduce((sum, p) => sum + p[axis], 0) / tail.length);

        const shared = [];
        const on = (test, what) => test && shared.push(what);
        on(!within(ink, land), 'arrow leaves the map');
        on(points.some(p => has(plateBox, p)), 'arrow on its name plate');
        on(points.some(p => pins.some(pin => has(pin, p))), 'arrow on a request pin');
        markers.forEach((other, j) => {
            if (j === i) return;
            const r = box(other);
            on(points.some(p => Math.hypot(p[0] - (r.left + r.right) / 2, p[1] - (r.top + r.bottom) / 2) < r.width / 2), `arrow on ${other.dataset.node}`);
        });

        const label = document.createElement('span');
        label.className = 'you-marker';
        label.textContent = text;
        label.style.cssText = `position:absolute;left:0;top:0;${word.css}`;
        map.append(label);
        const range = document.createRange();
        range.selectNodeContents(label);
        const start = box(label);
        const size = range.getBoundingClientRect();
        const zoom = Number(getComputedStyle(document.documentElement).getPropertyValue('--ui-magnification')) || 1;
        const gap = 3 * px;
        let first = null;
        for (const [side, share] of angle.words) {
            const left = { right: ink.right + gap, left: ink.left - gap - start.width }[side] ?? tailX - start.width * share;
            const top = { above: ink.top - gap - start.height, below: ink.bottom + gap }[side] ?? tailY - start.height / 2;
            label.style.left = `${(left - start.left) / zoom}px`;
            label.style.top = `${(top - start.top) / zoom}px`;
            // The letters' own height is the label's box: the font leaves the rest of its line empty.
            const drawn = box(label);
            const wordBox = { left: drawn.left, right: drawn.right, top: drawn.top, bottom: drawn.bottom };
            const problems = [...shared];
            if (!within(wordBox, land)) problems.push('word leaves the map');
            if (hit(wordBox, plateBox)) problems.push('word on its name plate');
            if (pins.some(pin => hit(wordBox, pin))) problems.push('word on a request pin');
            if (points.some(p => has(wordBox, p))) problems.push('word on the arrow');
            markers.forEach((other, j) => {
                const r = box(other);
                const [cx, cy] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
                const dx = Math.max(wordBox.left - cx, 0, cx - wordBox.right);
                const dy = Math.max(wordBox.top - cy, 0, cy - wordBox.bottom);
                if (Math.hypot(dx, dy) < r.width / 2 - 0.5) problems.push(j === i ? 'word on its own ring' : `word on ${other.dataset.node}`);
            });
            const result = { node: marker.dataset.node, word: [size.width, size.height].map(Math.round), problems, style: label.style.cssText };
            if (!problems.length) return result;
            first ??= result;
        }
        label.style.cssText = first.style;
        return first;
    };
    const regions = markers.map((_, i) => i).filter(i => !['pit', 'raid', 'daily', 'weekly'].includes(markers[i].dataset.node));
    return regions
        .filter(i => !node || markers[i].dataset.node === node)
        .map(i => {
            const result = put(i);
            if (node) return result;
            map.querySelectorAll('.you-marker').forEach(el => el.remove());
            slots[i].querySelector('.node-label').style.visibility = 'hidden';
            return result;
        });
}

/** Every picture of one screen; the whole map and the nod only where `whole` asks for them. */
async function picture(page, map, { id: screenId, whole }) {
    const tmp = mkdtempSync(resolve(tmpdir(), 'marker-party-'));
    let shots = 0;
    const convert = (...args) => execFileSync('convert', args);
    /** One close-up, centered on the ring; dimmed when that angle has no room. */
    const shoot = async (variant, angle, { node, lang, state }, frame = 0) => {
        const [result] = await page.evaluate(place, { arrow: arrows[variant.id], angle, text: WORD.text[lang], word: WORD, tipAt: TIP_AT, node, state });
        if (frame) await page.evaluate(() => (document.querySelector('.stage .you-marker').style.backgroundPositionX = '-72px'));
        const ring = await map.locator(`.marker[data-node="${node}"]`).boundingBox();
        const [w, h] = [ring.width * 4.6, ring.height * 6.2];
        const cell = resolve(tmp, `${shots++}.png`);
        await page.screenshot({ path: cell, clip: { x: ring.x + ring.width / 2 - w / 2, y: ring.y + ring.height / 2 - h / 2, width: w, height: h } });
        if (result.problems.length) convert(cell, '-modulate', '35,30', cell);
        return cell;
    };
    /** 256 flat colors: a third of the weight, and no difference to the eye. */
    const light = ['+dither', '-colors', '256'];
    /** Rows of cells to one sheet with a dark gutter. */
    const sheet = (rows, target) =>
        convert('-background', '#181818', ...rows.flatMap(cells => ['(', ...cells, '-bordercolor', '#181818', '-border', '3', '+append', ')']), '-append', ...light, target);
    try {
        const nod = [[], []];
        for (const variant of VARIANTS) {
            const rows = [];
            for (const row of ROWS) {
                const cells = [];
                for (const angle of ANGLES) cells.push(await shoot(variant, angle, row));
                rows.push(cells);
            }
            sheet(rows, resolve(out, `preview-${screenId}-${variant.id}.png`));
            for (const frame of whole ? [0, 1] : [0]) {
                const cells = [];
                for (const angle of ANGLES) cells.push(await shoot(variant, angle, OVERVIEW, frame));
                nod[frame].push(cells);
            }
            if (!whole) continue;
            await shoot(variant, ANGLES[0], ROWS[0]); // where a new player stands
            const target = resolve(out, `preview-map-${screenId}-${variant.id}.png`);
            await map.screenshot({ path: target });
            convert(target, ...light, target);
        }
        const frames = nod.filter(rows => rows.length).map((rows, f) => {
            const target = f ? resolve(tmp, 'lower.png') : resolve(out, `preview-${screenId}.png`);
            sheet(rows, target);
            return target;
        });
        // Two frames at the node frames' own pace (0.5s for the pair).
        if (whole) convert('-delay', '25', '-loop', '0', ...frames, '+dither', resolve(out, `nod-${screenId}.gif`));
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
}

/** One screen: boot, open the map, measure every word, take the pictures. */
async function run(browser, { id, width, height, density, whole }) {
    const lines = [];
    let failed = 0;
    // A phone's own pixel density, so its picture is as sharp as the phone.
    const context = await browser.newContext({ baseURL, viewport: { width, height }, deviceScaleFactor: density });
    const page = await context.newPage();
    await bootToHub(page, { beats: BEATS });
    const map = await openGateMap(page);
    await map.locator('.marker.framed').first().waitFor();
    // The square behind the dialog stops drawing: every screenshot waits on it.
    await page.evaluate(() => void globalThis.__pmdTestApi.arrange(() => new Promise(() => {})));
    const ring = await map.locator('.marker').first().evaluate(el => Math.round(el.getBoundingClientRect().width));
    lines.push(`${id} ${width}x${height}, region ring ${ring}px`);
    for (const variant of VARIANTS) {
        for (const [lang, text] of Object.entries(WORD.text)) {
            const fits = new Map(); // region → the angles with room
            const why = [];
            let size;
            for (const angle of ANGLES) {
                const rows = await page.evaluate(place, { arrow: arrows[variant.id], angle, text, word: WORD, tipAt: TIP_AT, node: null });
                for (const row of rows) {
                    size = row.word;
                    if (!fits.has(row.node)) fits.set(row.node, []);
                    if (row.problems.length) why.push(`      ${row.node} ${angle.id}: ${[...new Set(row.problems)].join('; ')}`);
                    else fits.get(row.node).push(angle.id);
                }
            }
            const homeless = [...fits.values()].filter(angles => !angles.length).length;
            failed += homeless;
            const each = ANGLES.map(({ id: angle }) => `${angle} ${[...fits.values()].filter(angles => angles.includes(angle)).length}`).join(', ');
            lines.push(`  ${variant.id.padEnd(8)} ${lang} ${text.padEnd(4)} word ${size.join('x')}  ${fits.size - homeless}/${fits.size} regions have an angle that fits (${each})`, ...why);
        }
    }
    await picture(page, map, { id, whole });
    return { lines, failed };
}

const browser = await chromium.launch();
try {
    const results = await Promise.all(SCREENS.map(screen => run(browser, screen)));
    const report = results.map(result => result.lines.join('\n'));
    console.log(report.join('\n\n'));
    writeFileSync(resolve(out, 'fit-report.txt'), `${report.join('\n\n')}\n`);
    process.exitCode = results.some(result => result.failed) ? 1 : 0;
} finally {
    await browser.close();
}
