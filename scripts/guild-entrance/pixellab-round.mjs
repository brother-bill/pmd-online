/**
 * The guild entrance's PixelLab round (doc 87 §3.5.9, ticket G-2; owner
 * 2026-12-14: "redo all three concepts with PixelLab ... generate INTO a crop
 * of the real square so palette, outline and scale match. No script-drawn
 * art."). This script draws nothing. It cuts the inputs out of the square's
 * own published pixels, asks PixelLab for the art, and records what it got.
 *
 *   node scripts/guild-entrance/pixellab-round.mjs plan   <out> [--concepts A,B,C] [--seeds 4]
 *   node scripts/guild-entrance/pixellab-round.mjs submit <out> [--concepts A,B,C] [--seeds 4]
 *   node scripts/guild-entrance/pixellab-round.mjs night  <out> <concept> <day-candidate.png>
 *
 * `plan` (no key, no cost) fetches v5's base and the objects around the hole
 * and the guild hall's painting from the CDN into `<out>/src/`, composes the
 * site crop with Xatu's counter and columns left out (every concept removes
 * them), and writes, per concept: the crop, the mask (white = generate), an
 * overlay of the two to check the mask by eye, and the request bodies under
 * `<out>/requests/`. `submit` does the same, then needs `PIXELLAB_API_KEY`:
 * it reads the balance, posts every request (one per seed), polls each
 * background job, and writes every image in the answer to
 * `<out>/results/<job>/`, the candidate pasted back into the site at 3x
 * beside it, and a ledger (`<out>/ledger.json`: endpoint, seed, job id,
 * usage, output sha256) for `docs/asset-attribution.md` when a pick ships.
 * `night` asks for the night version of a picked day candidate.
 *
 * Every input except the guild hall's is the game's published v5 square, so
 * the generator works INTO the real palette, outline and scale; the hall is
 * Explorers of Sky's painting (not the game's own), so its results go on the
 * pull request, never into `docs/`. Neither do the v5 crops: the square's
 * layout is Red Rescue Team's (doc 87 §3.5.2).
 *
 * The endpoints and fields are PixelLab's v2 API as its OpenAPI described them
 * on 2026-12-14 (`https://api.pixellab.ai/v2/openapi.json`): `inpaint-v3`
 * (up to 512x512, mask white = generate), `edit-images-v2` (`edit_with_text`,
 * one frame from 129 px up) and `background-jobs/{id}`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import pngjs from 'pngjs';

const { PNG } = pngjs;

const CDN = 'https://assets.tahatime.com';
const API = 'https://api.pixellab.ai/v2';
const V5 = 'feature/hub-world/square-v5';
const HALL = 'feature/zone/eos/g01p03a-png-878/frame0.png';

/** The site crop on v5, painting px: the dome (the hole), Ampharos's house and desk, the sand pad south. */
export const SITE = { x: 512, y: 336, w: 320, h: 256 };
/** The hall crop around its ladder alcove (x 306 to 360 on the painting, doc 87 §3.5.4). */
export const HALL_SITE = { x: 233, y: 0, w: 200, h: 256 };
/** What every concept clears: Xatu's counter and the two brick columns, all objects over the base. */
export const REMOVED = ['dome-counter', 'dome-fence-l', 'dome-fence-r'];

/** The square's own art, said in words, so the description and the crop agree. */
const STYLE = [
    'top-down town painting in the style of the surrounding pixel art',
    'same palette, same dark single-color outline, same soft shading with light from the upper left',
    'one pixel per pixel, no anti-aliasing, crisp hand-placed pixels',
].join('; ');

/**
 * Each concept: what is generated (the mask's boxes, painting px, the art
 * order's footprints) and the words. `[x0, y0, x1, y1]`, end exclusive.
 */
export const CONCEPTS = {
    A: {
        name: 'the lit door',
        mask: [
            [598, 458, 703, 563], // Xatu's enclosure and the sand pad: the apron
            [632, 440, 668, 472], // the dome's black door: the stair inside it
            [640, 416, 660, 442], // the banner over the door
        ],
        description:
            'A wide cream stone apron of square flagstones in front of the red dome. In the dome\'s arched doorway, behind an ornate gold grille, a stone staircase goes down into the ground, its steps fading into darkness. A small navy banner with a gold lamp emblem hangs on a rod above the doorway. Two wooden lamp posts with hanging lanterns stand at the apron\'s front corners.',
    },
    B: {
        name: 'the grand stair',
        mask: [
            [598, 458, 703, 563], // the apron along the dome's front and the stairwell south of it
            [688, 436, 710, 486], // the signpost at the apron's east end, toward Ampharos
        ],
        description:
            'A large open stairwell, four tiles wide, cut into the ground in front of the red dome: a paved stone landing along the dome\'s front, then eight wide stone steps going down toward the viewer, each step darker than the last until they disappear into darkness under the near rim. A low stone balustrade runs down both sides, with a small lantern on each top post and a wooden lamp post at each bottom end. A wooden signpost at the landing\'s east end hangs a navy board with a gold lamp emblem.',
    },
    C: {
        name: 'the lamp arch',
        mask: [
            [598, 458, 703, 563], // the stairwell and apron, a cell wider than B's
            [596, 423, 700, 472], // the arch over the stair head
        ],
        description:
            'A large open stairwell in front of the red dome, five tiles wide, eight stone steps going down toward the viewer into darkness, a plain stone curb along each side with a small footlight set into the wall at every step. Over the top of the stairs stands a stone archway: two stone pillars, each hung with a navy banner bearing a gold lamp emblem, a stone lintel, and a large brass lantern in a cradle on top of the lintel.',
    },
};

/** The hall's end, per concept: the stairs' foot in the ladder alcove, seen from the hall. */
const HALL_MASK = [[300, 0, 366, 200]];
const HALL_DESCRIPTION = {
    A: 'Replace the ladder with a narrow stone staircase rising north out of the alcove toward daylight, its walls cream stone, a navy banner with a gold lamp emblem at the top of the flight.',
    B: 'Replace the ladder with a wide stone staircase rising north out of the alcove toward daylight, a low stone balustrade on each side with small lanterns on the posts.',
    C: 'Replace the ladder with a wide stone staircase rising north out of the alcove toward daylight, a footlight in the side walls at every step, warm lamplight falling down the stairs from the top.',
};

const NIGHT_DESCRIPTION =
    'The same scene at night: deep blue night shading over the grass and buildings, every lantern lit with a warm orange glow and a soft pool of light on the ground around it, warm light rising from the stairwell. Keep every shape and every pixel of the layout.';

// ── PNG helpers ─────────────────────────────────────────────────────────

function readPng(file) {
    return PNG.sync.read(fs.readFileSync(file));
}

function writePng(file, png) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, PNG.sync.write(png));
}

function blank(w, h) {
    const png = new PNG({ width: w, height: h });
    png.data.fill(0);
    return png;
}

/** Straight-alpha "over", `src` placed at (`dx`, `dy`) in `dst`. */
function over(dst, src, dx, dy) {
    for (let y = 0; y < src.height; y++) {
        for (let x = 0; x < src.width; x++) {
            const tx = dx + x;
            const ty = dy + y;
            if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
            const s = (y * src.width + x) * 4;
            const a = src.data[s + 3] / 255;
            if (a === 0) continue;
            const d = (ty * dst.width + tx) * 4;
            for (let c = 0; c < 3; c++) dst.data[d + c] = Math.round(src.data[s + c] * a + dst.data[d + c] * (1 - a));
            dst.data[d + 3] = Math.max(dst.data[d + 3], src.data[s + 3]);
        }
    }
}

function crop(src, { x, y, w, h }) {
    const out = blank(w, h);
    PNG.bitblt(src, out, x, y, w, h, 0, 0);
    return out;
}

/** White inside any box (painting px), black elsewhere, in the crop's frame. */
function maskFor(boxes, site) {
    const m = blank(site.w, site.h);
    for (let y = 0; y < site.h; y++) {
        for (let x = 0; x < site.w; x++) {
            const px = site.x + x;
            const py = site.y + y;
            const on = boxes.some(([x0, y0, x1, y1]) => px >= x0 && px < x1 && py >= y0 && py < y1);
            const i = (y * site.w + x) * 4;
            m.data[i] = m.data[i + 1] = m.data[i + 2] = on ? 255 : 0;
            m.data[i + 3] = 255;
        }
    }
    return m;
}

/** The crop with the mask tinted over it, for checking the boxes by eye. */
function overlay(img, mask) {
    const out = blank(img.width, img.height);
    img.data.copy(out.data);
    for (let i = 0; i < out.data.length; i += 4) {
        if (mask.data[i] === 255) {
            out.data[i] = Math.round(out.data[i] * 0.5 + 255 * 0.5);
            out.data[i + 1] = Math.round(out.data[i + 1] * 0.5);
            out.data[i + 2] = Math.round(out.data[i + 2] * 0.5 + 255 * 0.5);
        }
    }
    return out;
}

function upscale(img, k) {
    const out = blank(img.width * k, img.height * k);
    for (let y = 0; y < out.height; y++) {
        for (let x = 0; x < out.width; x++) {
            const s = (Math.floor(y / k) * img.width + Math.floor(x / k)) * 4;
            img.data.copy(out.data, (y * out.width + x) * 4, s, s + 4);
        }
    }
    return out;
}

const b64 = png => PNG.sync.write(png).toString('base64');
const sha256 = buf => createHash('sha256').update(buf).digest('hex');

// ── Inputs ──────────────────────────────────────────────────────────────

async function fetchTo(key, file) {
    if (fs.existsSync(file)) return;
    const res = await fetch(`${CDN}/${key}`);
    if (!res.ok) throw new Error(`${key}: HTTP ${res.status}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

/** v5's base with every contract object that touches the site composed over it, foot line order, minus REMOVED. */
async function composeSite(out) {
    const src = path.join(out, 'src');
    await fetchTo(`${V5}/square-v5.json`, path.join(src, 'square-v5.json'));
    await fetchTo(`${V5}/base.png`, path.join(src, 'base.png'));
    await fetchTo(HALL, path.join(src, 'hall.png'));
    const contract = JSON.parse(fs.readFileSync(path.join(src, 'square-v5.json'), 'utf8'));
    const world = readPng(path.join(src, 'base.png'));
    const near = contract.objects
        .filter(o => !REMOVED.includes(o.id))
        .filter(o => o.x < SITE.x + SITE.w && o.y < SITE.y + SITE.h && o.x > SITE.x - 200 && o.y > SITE.y - 200)
        .sort((a, b) => a.footY - b.footY);
    for (const o of near) {
        const file = path.join(src, o.sheet);
        await fetchTo(`${V5}/${o.sheet}`, file);
        over(world, readPng(file), o.x, o.y);
    }
    return { site: crop(world, SITE), hall: crop(readPng(path.join(src, 'hall.png')), HALL_SITE) };
}

// ── Requests ────────────────────────────────────────────────────────────

function inpaintBody(img, mask, description, seed) {
    const size = { width: img.width, height: img.height };
    return {
        description,
        inpainting_image: { image: { type: 'base64', base64: b64(img), format: 'png' }, size },
        mask_image: { image: { type: 'base64', base64: b64(mask), format: 'png' }, size },
        seed,
        no_background: false,
        crop_to_mask: true,
    };
}

function nightBody(img, seed) {
    return {
        method: 'edit_with_text',
        edit_images: [{ image: { type: 'base64', base64: b64(img), format: 'png' }, width: img.width, height: img.height }],
        image_size: { width: img.width, height: img.height },
        description: NIGHT_DESCRIPTION,
        seed,
        no_background: false,
    };
}

/** Every job of a round: per concept, the site's day inpaint and the hall's, one per seed. */
function plan(inputs, concepts, seeds) {
    const jobs = [];
    for (const id of concepts) {
        const c = CONCEPTS[id];
        const siteMask = maskFor(c.mask, SITE);
        const hallMask = maskFor(HALL_MASK, HALL_SITE);
        for (let s = 0; s < seeds; s++) {
            const seed = 8700 + s;
            jobs.push({
                name: `${id}-site-day-seed${seed}`, concept: id, kind: 'site', endpoint: 'inpaint-v3', seed,
                input: inputs.site, mask: siteMask,
                body: inpaintBody(inputs.site, siteMask, `${c.description} ${STYLE}.`, seed),
            });
            jobs.push({
                name: `${id}-hall-seed${seed}`, concept: id, kind: 'hall', endpoint: 'inpaint-v3', seed,
                input: inputs.hall, mask: hallMask,
                body: inpaintBody(inputs.hall, hallMask, `${HALL_DESCRIPTION[id]} ${STYLE}.`, seed),
            });
        }
    }
    return jobs;
}

function writePlan(out, inputs, jobs) {
    writePng(path.join(out, 'inputs', 'site.png'), inputs.site);
    writePng(path.join(out, 'inputs', 'hall.png'), inputs.hall);
    for (const job of jobs) {
        const tag = `${job.concept}-${job.kind}`;
        writePng(path.join(out, 'inputs', `${tag}-mask.png`), job.mask);
        writePng(path.join(out, 'inputs', `${tag}-overlay-3x.png`), upscale(overlay(job.input, job.mask), 3));
        fs.mkdirSync(path.join(out, 'requests'), { recursive: true });
        fs.writeFileSync(path.join(out, 'requests', `${job.name}.json`), JSON.stringify({ endpoint: job.endpoint, body: job.body }));
    }
}

// ── PixelLab ────────────────────────────────────────────────────────────

async function api(method, route, body) {
    const key = process.env.PIXELLAB_API_KEY;
    if (!key) throw new Error('PIXELLAB_API_KEY is not set: `plan` needs none, `submit` and `night` do');
    const res = await fetch(`${API}/${route}`, {
        method,
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${route}: HTTP ${res.status} ${text.slice(0, 400)}`);
    return JSON.parse(text);
}

/** Every `{ base64 }` anywhere in an answer, in order: the job's images, whatever the endpoint calls them. */
export function imagesIn(value, found = []) {
    if (Array.isArray(value)) value.forEach(v => imagesIn(v, found));
    else if (value && typeof value === 'object') {
        if (typeof value.base64 === 'string') found.push(value.base64.replace(/^data:image\/\w+;base64,/, ''));
        else Object.values(value).forEach(v => imagesIn(v, found));
    }
    return found;
}

async function runJob(out, job, ledger) {
    const started = await api('POST', job.endpoint, job.body);
    const id = started.background_job_id;
    let status = started;
    for (let waited = 0; ; waited += 6) {
        if (waited > 600) throw new Error(`${job.name}: job ${id} still running after 10 min`);
        await new Promise(r => setTimeout(r, 6000));
        status = await api('GET', `background-jobs/${id}`);
        if (status.status === 'completed' || status.status === 'failed') break;
    }
    const dir = path.join(out, 'results', job.name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify({ ...status, last_response: undefined }, null, 2));
    const images = status.status === 'completed' ? imagesIn(status.last_response) : [];
    const outputs = images.map((data, i) => {
        const buf = Buffer.from(data, 'base64');
        const file = path.join(dir, `out-${i}.png`);
        fs.writeFileSync(file, buf);
        const got = PNG.sync.read(buf);
        // crop_to_mask answers the crop's size; anything else is kept, not pasted.
        if (got.width === job.input.width && got.height === job.input.height) {
            writePng(path.join(dir, `out-${i}-3x.png`), upscale(got, 3));
        }
        return { file: path.relative(out, file), sha256: sha256(buf), width: got.width, height: got.height };
    });
    ledger.push({
        job: job.name, endpoint: job.endpoint, seed: job.seed, backgroundJobId: id, status: status.status,
        usage: status.usage ?? started.usage ?? null, description: job.body.description, outputs,
        at: new Date().toISOString(),
    });
    console.log(`${job.name}: ${status.status}, ${outputs.length} image(s)`);
}

// ── Main ────────────────────────────────────────────────────────────────

function option(args, name, fallback) {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : fallback;
}

async function main(argv) {
    const [mode, outArg, ...rest] = argv;
    if (!['plan', 'submit', 'night'].includes(mode) || !outArg) {
        console.error('usage: pixellab-round.mjs plan|submit <out> [--concepts A,B,C] [--seeds 4]\n       pixellab-round.mjs night <out> <concept> <day.png>');
        process.exit(2);
    }
    const out = path.resolve(outArg);
    const ledgerFile = path.join(out, 'ledger.json');
    const ledger = fs.existsSync(ledgerFile) ? JSON.parse(fs.readFileSync(ledgerFile, 'utf8')) : [];
    if (mode === 'night') {
        const [concept, dayFile] = rest;
        const day = readPng(path.resolve(dayFile));
        const job = { name: `${concept}-site-night-${path.basename(dayFile, '.png')}`, concept, kind: 'night', endpoint: 'edit-images-v2', seed: 8800, input: day };
        job.body = nightBody(day, job.seed);
        console.log('balance', JSON.stringify(await api('GET', 'balance')));
        await runJob(out, job, ledger);
    } else {
        const concepts = option(rest, 'concepts', 'A,B,C').split(',');
        const seeds = Number(option(rest, 'seeds', '4'));
        for (const id of concepts) if (!CONCEPTS[id]) throw new Error(`no concept ${id}`);
        const inputs = await composeSite(out);
        const jobs = plan(inputs, concepts, seeds);
        writePlan(out, inputs, jobs);
        console.log(`${jobs.length} job(s) for ${concepts.join(', ')}, ${seeds} seed(s) each; inputs and requests in ${out}`);
        if (mode === 'submit') {
            console.log('balance', JSON.stringify(await api('GET', 'balance')));
            for (const job of jobs) {
                await runJob(out, job, ledger);
                fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));
            }
        }
    }
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
    main(process.argv.slice(2)).catch(err => {
        console.error(err.message);
        process.exit(1);
    });
}
