/**
 * Author a camp's heightmap, the first pass (ticket #3303, step 3).
 *
 * Reads `public/maps/<camp>.json` and writes `public/maps/heightmaps/<camp>.png`:
 * an 8-bit greyscale PNG, one texel per `CAMP_3D.texelPx` painting px, that
 * `features/home/view-3d/camp/camp-heightfield.ts` samples and `camp-3d-ground.ts`
 * draws the camp's ground from. Nothing here is the artefact: the PNG is, and it
 * stays hand-editable, so the script REFUSES to overwrite one that exists
 * unless told `--force`.
 *
 * What the first pass draws, from the map alone:
 *  - the clearing, a gentle rise from south to north with soft ripples
 *    (`CAMP_3D.author`), so flat ground is not a plane;
 *  - the obstacle band at the map's edges — every collider texel connected
 *    to the border — raised as a bank under the painted trees, ramping up
 *    over `bankRampTexels` from the ground beside it, so the walkable edge
 *    never meets a step. Interior colliders (a tent, the campfire) stay at
 *    ground level: they are props, not hills;
 *  - the yard, `campYardSquare` round the `house` point, FLAT at the
 *    door's height and blended into the ground over `yardBlendPx` past its
 *    edge, so a piece placed at the top tier never leans.
 *
 * The PNG writer is `node:zlib` (deflate and CRC-32): there is no PNG
 * dependency in this workspace, and a heightmap is four chunks.
 *
 * Run (from apps/pmd-online):
 *   pnpm run author:camp-heightmap forest            # refuses an existing PNG
 *   pnpm run author:camp-heightmap forest --force    # overwrites it
 *   pnpm run author:camp-heightmap forest --out /tmp/forest.png
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { campYardSquare, type GrayImage } from '../src/app/features/home/view-3d/camp/camp-heightfield.ts';
import { readDistrictMap, type ColliderSpec, type MapPoint, type MapRect, type TiledMapJson } from '../src/app/features/town/scenes/district/district-map.ts';
import { CAMP_3D } from '../src/app/features/home/config/camp-3d.config.ts';

type AuthorConfig = Pick<typeof CAMP_3D, 'texelPx' | 'author'>;

/** Everything the pass decided, for the summary and the spec. */
export interface AuthoredHeightmap {
    readonly image: GrayImage;
    /** The door's texel value: what the yard square is flat at, or null with no `house` point. */
    readonly doorValue: number | null;
    /** The flattened square in painting px, or null with no `house` point. */
    readonly yard: MapRect | null;
    /** How many texels the edge bank covers. */
    readonly bankTexels: number;
}

function insideCollider(point: MapPoint, colliders: readonly ColliderSpec[]): boolean {
    return colliders.some(c => c.kind === 'rect'
        ? point.x >= c.x && point.x < c.x + c.w && point.y >= c.y && point.y < c.y + c.h
        : (point.x - c.cx) ** 2 + (point.y - c.cy) ** 2 < c.r * c.r);
}

/** Euclidean distance from a point to a rect's edge; 0 inside. */
function distanceToRect(point: MapPoint, rect: MapRect): number {
    const dx = Math.max(rect.x - point.x, 0, point.x - (rect.x + rect.w));
    const dy = Math.max(rect.y - point.y, 0, point.y - (rect.y + rect.h));
    return Math.hypot(dx, dy);
}

/**
 * The collider texels joined to the map's border (4-way): the tree band, as
 * opposed to a prop standing in the clearing.
 */
export function edgeBand(blocked: Uint8Array, cols: number, rows: number): Uint8Array {
    const band = new Uint8Array(cols * rows);
    const queue: number[] = [];
    const seed = (index: number) => {
        if (blocked[index] && !band[index]) { band[index] = 1; queue.push(index); }
    };
    for (let i = 0; i < cols; i++) { seed(i); seed((rows - 1) * cols + i); }
    for (let j = 0; j < rows; j++) { seed(j * cols); seed(j * cols + cols - 1); }
    for (let head = 0; head < queue.length; head++) {
        const index = queue[head];
        const i = index % cols;
        if (i > 0) seed(index - 1);
        if (i < cols - 1) seed(index + 1);
        if (index >= cols) seed(index - cols);
        if (index < (rows - 1) * cols) seed(index + cols);
    }
    return band;
}

/** Each texel's 4-way distance in texels to the nearest `level` texel; `Infinity` with none. */
export function distanceFromLevel(level: Uint8Array, cols: number, rows: number): Float64Array {
    const distance = new Float64Array(cols * rows).fill(Number.POSITIVE_INFINITY);
    const queue: number[] = [];
    for (let index = 0; index < level.length; index++) {
        if (level[index]) { distance[index] = 0; queue.push(index); }
    }
    for (let head = 0; head < queue.length; head++) {
        const index = queue[head];
        const next = distance[index] + 1;
        const i = index % cols;
        const visit = (other: number) => {
            if (distance[other] > next) { distance[other] = next; queue.push(other); }
        };
        if (i > 0) visit(index - 1);
        if (i < cols - 1) visit(index + 1);
        if (index >= cols) visit(index - cols);
        if (index < (rows - 1) * cols) visit(index + cols);
    }
    return distance;
}

/** The first pass over a camp map. Pure: the same map and config give the same bytes. */
export function authorCampHeightmap(map: TiledMapJson, config: AuthorConfig = CAMP_3D): AuthoredHeightmap {
    const data = readDistrictMap(map);
    const { texelPx, author } = config;
    const cols = Math.ceil(data.widthPx / texelPx);
    const rows = Math.ceil(data.heightPx / texelPx);
    const centre = (index: number): MapPoint => ({
        x: (index % cols) * texelPx + texelPx / 2,
        y: Math.floor(index / cols) * texelPx + texelPx / 2,
    });

    // The clearing: a south-to-north rise and soft ripples, in texel values.
    const ground = (point: MapPoint): number => {
        const rise = author.clearingRise * (1 - point.y / data.heightPx);
        const phase = (2 * Math.PI) / author.rippleWavelengthPx;
        const ripple = author.rippleAmplitude * Math.sin(point.x * phase) * Math.cos(point.y * phase);
        return author.floor + rise + ripple;
    };

    const house = data.anchors.get('house') ?? null;
    const yard = house ? campYardSquare(house) : null;
    const doorValue = house ? ground(house) : null;
    // A texel whose centre is within one texel of the square interpolates
    // into it, so it is flat too: every px INSIDE the square then samples
    // flat texels only.
    const flatRect = yard
        ? { x: yard.x - texelPx, y: yard.y - texelPx, w: yard.w + 2 * texelPx, h: yard.h + 2 * texelPx }
        : null;
    const isFlat = (point: MapPoint): boolean => !!flatRect && distanceToRect(point, flatRect) === 0;

    // The level ground, before the bank: the clearing blended into the flat yard.
    const level = (point: MapPoint): number => {
        const value = ground(point);
        if (!yard || doorValue === null) return value;
        if (isFlat(point)) return doorValue;
        const weight = Math.max(0, 1 - distanceToRect(point, yard) / author.yardBlendPx);
        return value + (doorValue - value) * weight;
    };

    const blocked = new Uint8Array(cols * rows);
    for (let index = 0; index < blocked.length; index++) {
        blocked[index] = insideCollider(centre(index), data.rawColliders) ? 1 : 0;
    }
    const band = edgeBand(blocked, cols, rows);
    const levelTexels = new Uint8Array(cols * rows);
    let bankTexels = 0;
    for (let index = 0; index < band.length; index++) {
        // The yard wins over the bank: a square that overlaps the band is
        // still flat, and the bank climbs away from it.
        const inBand = band[index] && !isFlat(centre(index));
        levelTexels[index] = inBand ? 0 : 1;
        if (inBand) bankTexels++;
    }
    const distance = distanceFromLevel(levelTexels, cols, rows);

    const image = new Uint8Array(cols * rows);
    for (let index = 0; index < image.length; index++) {
        const point = centre(index);
        let value = level(point);
        if (!levelTexels[index]) {
            // The first texel in from the ground stays level, so the walkable
            // edge never meets a step; the ramp starts behind it.
            const ramp = Math.min(1, Math.max(0, (distance[index] - 1) / author.bankRampTexels));
            value += author.bankRise * ramp;
        }
        image[index] = Math.round(Math.min(255, Math.max(0, value)));
    }
    return {
        image: { w: cols, h: rows, data: image },
        doorValue: doorValue === null ? null : Math.round(Math.min(255, Math.max(0, doorValue))),
        yard,
        bankTexels,
    };
}

const PNG_SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, body: Uint8Array): Uint8Array {
    const out = new Uint8Array(12 + body.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(body, 8);
    view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
    return out;
}

/** An 8-bit greyscale PNG (colour type 0, no interlace, filter 0 on every row). */
export function encodeGrayPng(image: GrayImage): Uint8Array {
    const { w, h, data } = image;
    if (data.length !== w * h) throw new Error(`image ${w}×${h} needs ${w * h} bytes, got ${data.length}`);
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, w);
    view.setUint32(4, h);
    header[8] = 8; // bit depth
    header[9] = 0; // colour type: greyscale
    const raw = new Uint8Array((w + 1) * h);
    for (let y = 0; y < h; y++) {
        raw[y * (w + 1)] = 0;
        raw.set(data.subarray(y * w, (y + 1) * w), y * (w + 1) + 1);
    }
    const parts = [PNG_SIGNATURE, chunk('IHDR', header), chunk('IDAT', new Uint8Array(deflateSync(raw, { level: 9 }))), chunk('IEND', new Uint8Array(0))];
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    parts.reduce((at, part) => { out.set(part, at); return at + part.length; }, 0);
    return out;
}

export interface RunOptions {
    /** The app root the map is read from; `public/maps/<camp>.json` under it. */
    readonly root?: string;
    readonly log?: (line: string) => void;
}

/** The CLI. Returns the exit code rather than exiting, so a spec can drive it. */
export function run(argv: readonly string[], options: RunOptions = {}): number {
    const root = options.root ?? process.cwd();
    const log = options.log ?? ((line: string) => console.log(line));
    const args = [...argv];
    const force = args.includes('--force');
    const outIndex = args.indexOf('--out');
    const out = outIndex >= 0 ? args[outIndex + 1] : undefined;
    const positional = args.filter((arg, i) => !arg.startsWith('--') && (outIndex < 0 || i !== outIndex + 1));
    const camp = positional[0];
    if (!camp || positional.length > 1 || (outIndex >= 0 && !out)) {
        log('usage: author:camp-heightmap <camp> [--force] [--out <png>]');
        return 2;
    }
    const mapPath = resolve(root, 'public/maps', `${camp}.json`);
    if (!existsSync(mapPath)) {
        log(`no map at ${mapPath}`);
        return 2;
    }
    const target = out ? resolve(root, out) : resolve(root, 'public/maps/heightmaps', `${camp}.png`);
    if (existsSync(target) && !force) {
        log(`${target} exists; it is hand-editable, so pass --force to overwrite it`);
        return 1;
    }
    const map = JSON.parse(readFileSync(mapPath, 'utf-8')) as TiledMapJson;
    const authored = authorCampHeightmap(map);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, encodeGrayPng(authored.image));
    const { image } = authored;
    let low = 255, high = 0;
    for (const value of image.data) { low = Math.min(low, value); high = Math.max(high, value); }
    log(`${target}: ${image.w}×${image.h} texels of ${CAMP_3D.texelPx} px, values ${low}..${high}`);
    log(`  bank: ${authored.bankTexels} texels; yard: ${authored.yard
        ? `${authored.yard.w}×${authored.yard.h} px at (${authored.yard.x},${authored.yard.y}), flat at ${authored.doorValue}`
        : 'none (no house point)'}`);
    return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    process.exitCode = run(process.argv.slice(2));
}
