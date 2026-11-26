/**
 * Friend-area collision review: one image per zone map, the painting on the
 * left and the same painting under its collision on the right (owner playtest
 * 2026-11-21: "the hitboxes are flipped" on Volcanic Pit).
 *
 * The right panel is what a visit really walks on: the map's `obstacles`
 * after its bridges and stepping stones (the geometry `ZoneScene` and
 * `camp-layout.spec.ts` read), flooded from the arrival with the walker's own
 * 16×16 feet box (`campReach`).
 *
 * - red hatch: solid (a collider covers it)
 * - clear: open ground the arrival reaches
 * - yellow-and-black stripes: open ground the arrival does NOT reach (a pocket)
 * - blue: the camp's open water, where only a swimmer stands
 * - cyan: an exit; white cross: the arrival; magenta dot: a station
 *
 * The paintings come off the asset tree (`ASSET_BASE_URL`, default the
 * CDN, `scripts/assets/asset-base.ts`), or from `--paintings <dir>` holding
 * `<slug>.png`.
 *
 * Run:
 *   pnpm run render:zone-collision                    # every zone map
 *   pnpm run render:zone-collision -- volcanic-pit crater
 *   pnpm run render:zone-collision -- --out /tmp/review --scale 2 volcanic-pit
 *   pnpm run render:zone-collision -- --maps <dir of old zone-*.json> --suffix .before volcanic-pit
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { decodePng, type RgbaImage } from '../src/app/shared/lib/wardrobe/wardrobe-art.ts';
import { readDistrictMap, type TiledMapJson } from '../src/app/core/scenes/district-kit/district-map.ts';
import { safeGroundSurfaces, supportedGroundColliders } from '../src/app/core/scenes/district-kit/district-ground-surfaces.ts';
import { campGroundOf, campReach, type CampGround } from '../src/app/features/home/lib/camps/camp-layout.ts';
import { assetBase } from './assets/asset-base.ts';
import { recordsDir } from './lib/records-dir.cjs';

const ROOT = join(import.meta.dirname, '..');
const GAP = 8;

/** The walk geometry a visit stands on, as `camp-layout.spec.ts` builds it. */
export function zoneGround(json: TiledMapJson): CampGround {
    const map = readDistrictMap(json);
    const spawn = map.anchors.get('spawn');
    if (!spawn) throw new Error('map has no spawn');
    const surfaces = safeGroundSurfaces(map.rawColliders, map.groundSurfaces, map.supportableWater);
    const colliders = supportedGroundColliders(map.rawColliders, surfaces, map.supportableWater);
    return campGroundOf({ ...map, colliders }, spawn);
}

type Rgb = readonly [number, number, number];

/** Per pixel: 0 open and reached, 1 solid, 2 open and unreached. */
export function collisionClasses(ground: CampGround): Uint8Array {
    const { width, height } = ground;
    const solid = new Uint8Array(width * height);
    for (const c of ground.colliders) {
        if (c.kind === 'rect') {
            for (let y = Math.max(0, Math.floor(c.y)); y < Math.min(height, Math.ceil(c.y + c.h)); y++) {
                for (let x = Math.max(0, Math.floor(c.x)); x < Math.min(width, Math.ceil(c.x + c.w)); x++) solid[y * width + x] = 1;
            }
        } else {
            for (let y = Math.max(0, Math.floor(c.cy - c.r)); y < Math.min(height, Math.ceil(c.cy + c.r)); y++) {
                for (let x = Math.max(0, Math.floor(c.cx - c.r)); x < Math.min(width, Math.ceil(c.cx + c.r)); x++) {
                    if ((x + 0.5 - c.cx) ** 2 + (y + 0.5 - c.cy) ** 2 < c.r ** 2) solid[y * width + x] = 1;
                }
            }
        }
    }
    const reached = new Uint8Array(width * height);
    for (const id of campReach(ground)) {
        const [px, py] = id.split(',').map(Number);
        for (let y = Math.max(0, py); y < Math.min(height, py + 16); y++) {
            for (let x = Math.max(0, px - 8); x < Math.min(width, px + 8); x++) reached[y * width + x] = 1;
        }
    }
    const out = new Uint8Array(width * height);
    for (let i = 0; i < out.length; i++) out[i] = solid[i] ? 1 : reached[i] ? 0 : 2;
    return out;
}

function crc32(bytes: Uint8Array): number {
    let crc = ~0;
    for (const b of bytes) {
        crc ^= b;
        for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    return ~crc >>> 0;
}

/** An 8-bit RGBA PNG. */
export function encodePng(image: RgbaImage): Uint8Array {
    const { width, height, data } = image;
    const raw = new Uint8Array((width * 4 + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (width * 4 + 1)] = 0;
        raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
    }
    const chunk = (type: string, body: Uint8Array) => {
        const out = new Uint8Array(12 + body.length);
        const view = new DataView(out.buffer);
        view.setUint32(0, body.length);
        out.set(Buffer.from(type, 'ascii'), 4);
        out.set(body, 8);
        view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
        return out;
    };
    const header = new Uint8Array(13);
    const hv = new DataView(header.buffer);
    hv.setUint32(0, width);
    hv.setUint32(4, height);
    header.set([8, 6, 0, 0, 0], 8);
    const parts = [
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', header),
        chunk('IDAT', new Uint8Array(deflateSync(raw))),
        chunk('IEND', new Uint8Array(0)),
    ];
    return Buffer.concat(parts);
}

/** The review image: painting | painting under collision, both magnified `scale` times. */
export function renderReview(painting: RgbaImage, ground: CampGround, scale = 1): RgbaImage {
    const { width, height } = ground;
    const classes = collisionClasses(ground);
    const outW = (width * 2 * scale) + GAP;
    const outH = height * scale;
    const data = new Uint8Array(outW * outH * 4).fill(34);
    const tint = (base: Rgb, over: Rgb, a: number): Rgb =>
        [base[0] * (1 - a) + over[0] * a, base[1] * (1 - a) + over[1] * a, base[2] * (1 - a) + over[2] * a];
    const water = new Uint8Array(width * height);
    for (const r of ground.water ?? []) {
        for (let y = Math.max(0, r.y); y < Math.min(height, r.y + r.h); y++) {
            for (let x = Math.max(0, r.x); x < Math.min(width, r.x + r.w); x++) water[y * width + x] = 1;
        }
    }
    const exit = new Uint8Array(width * height);
    for (const r of ground.exits) {
        for (let y = Math.max(0, r.y); y < Math.min(height, r.y + r.h); y++) {
            for (let x = Math.max(0, r.x); x < Math.min(width, r.x + r.w); x++) exit[y * width + x] = 1;
        }
    }
    const put = (x: number, y: number, c: Rgb) => {
        const i = (y * outW + x) * 4;
        data[i] = Math.round(c[0]); data[i + 1] = Math.round(c[1]); data[i + 2] = Math.round(c[2]); data[i + 3] = 255;
    };
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const p = y < painting.height && x < painting.width ? (y * painting.width + x) * 4 : -1;
            const base: Rgb = p >= 0 ? [painting.data[p], painting.data[p + 1], painting.data[p + 2]] : [0, 0, 0];
            const i = y * width + x;
            let over = base;
            // Solid is a red wash with a dark diagonal hatch, so it reads on red
            // art (lava) too; a pocket is a yellow-and-black stripe.
            const stripe = ((x + y) >> 1) & 1;
            if (classes[i] === 1) over = stripe ? tint(base, [255, 30, 50], 0.55) : tint(base, [90, 0, 20], 0.7);
            else if (classes[i] === 2) over = stripe ? [255, 230, 0] : [0, 0, 0];
            if (water[i]) over = tint(over, [40, 110, 255], 0.45);
            if (exit[i]) over = tint(over, [0, 255, 255], 0.6);
            for (let sy = 0; sy < scale; sy++) {
                for (let sx = 0; sx < scale; sx++) {
                    put(x * scale + sx, y * scale + sy, base);
                    put(width * scale + GAP + x * scale + sx, y * scale + sy, over);
                }
            }
        }
    }
    const mark = (cx: number, cy: number, c: Rgb, cross: boolean) => {
        for (let d = -6; d <= 6; d++) {
            for (let t = -1; t <= 1; t++) {
                const pts = cross ? [[cx + d, cy + t], [cx + t, cy + d]] : [];
                for (const [x, y] of pts) {
                    const ox = width * scale + GAP + x;
                    if (ox >= width * scale + GAP && ox < outW && y >= 0 && y < outH) put(ox, y, c);
                }
            }
        }
        if (!cross) {
            for (let y = -4; y <= 4; y++) {
                for (let x = -4; x <= 4; x++) {
                    const ox = width * scale + GAP + cx + x;
                    if (x * x + y * y <= 16 && ox < outW && cy + y >= 0 && cy + y < outH) put(ox, cy + y, c);
                }
            }
        }
    };
    for (const station of ground.stations) mark(Math.round(station.x * scale), Math.round(station.y * scale), [255, 0, 255], false);
    mark(Math.round(ground.spawn.x * scale), Math.round(ground.spawn.y * scale), [255, 255, 255], true);
    return { width: outW, height: outH, data };
}

function paintingPath(json: TiledMapJson): string {
    const layer = json.layers.find(l => l.type === 'imagelayer') as { image?: string } | undefined;
    if (!layer?.image) throw new Error('map has no painting');
    return layer.image;
}

/** A painting from `dir` when one is given, else from the asset tree at `base`. */
async function readPainting(slug: string, image: string, dir: string | undefined, base: string): Promise<Uint8Array> {
    if (dir) return readFileSync(join(dir, `${slug}.png`));
    const response = await fetch(`${base}/${image.replace(/^\/+/, '')}`);
    if (!response.ok) throw new Error(`${image}: HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
}

export async function run(args: string[]): Promise<void> {
    let out = recordsDir('review', 'friend-area-collision');
    let paintings: string | undefined;
    let maps = join(ROOT, 'public/maps');
    let suffix = '';
    let scale = 1;
    const slugs: string[] = [];
    for (let i = 0; i < args.length; i++) {
        // pnpm hands its own `--` separator through.
        if (args[i] === '--') continue;
        if (args[i] === '--out') out = resolve(args[++i]);
        else if (args[i] === '--paintings') paintings = resolve(args[++i]);
        else if (args[i] === '--maps') maps = resolve(args[++i]);
        else if (args[i] === '--suffix') suffix = args[++i];
        else if (args[i] === '--scale') scale = Number(args[++i]);
        else slugs.push(args[i]);
    }
    const all = readdirSync(maps)
        .filter(f => /^zone-.+\.json$/.test(f))
        .map(f => f.slice('zone-'.length, -'.json'.length));
    const chosen = slugs.length ? slugs : all;
    // Only a run that reads the paintings off a tree names one.
    const base = paintings ? '' : assetBase({ script: 'render-zone-collision' });
    mkdirSync(out, { recursive: true });
    for (const slug of chosen) {
        const file = join(maps, `zone-${slug}.json`);
        if (!existsSync(file)) throw new Error(`no map for ${slug}`);
        const json = JSON.parse(readFileSync(file, 'utf8')) as TiledMapJson;
        const painting = decodePng(await readPainting(slug, paintingPath(json), paintings, base), d => new Uint8Array(inflateSync(d)));
        const ground = zoneGround(json);
        const classes = collisionClasses(ground);
        const share = (k: number) => (100 * classes.filter(c => c === k).length / classes.length).toFixed(0);
        writeFileSync(join(out, `${slug}${suffix}.png`), encodePng(renderReview(painting, ground, scale)));
        console.log(`${slug}: solid ${share(1)}%, reached ${share(0)}%, pocket ${share(2)}%`);
    }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
    run(process.argv.slice(2)).catch(error => {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    });
}
