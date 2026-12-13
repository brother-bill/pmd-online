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
 *  - the yard, `campYardSquare` round the `house` point (the camp's own
 *    yard limit, `campYardLimit`), FLAT at the door's height and blended
 *    into the ground over `yardBlendPx` past its edge, so a piece placed on
 *    the largest yard the camp sells never leans.
 *
 * `--reflatten-yard` is the second mode, for a PNG that exists and may be
 * hand-edited (#4606, when the largest yard grew from 13×13 to 15×15; #6142,
 * when Snow, Cliff, Canyon, Cave Stop and Forest grew to 19×19). It reads the committed PNG,
 * flattens ONLY the yard square (and the one texel ring that interpolates
 * into it) at the door texel's own value, blends the texels within
 * `yardBlendPx` of the square towards it, and leaves every other texel
 * exactly as it was (`reflattenCampYard`). A texel whose centre lies inside
 * one of the map's colliders keeps its byte too (the edge bank under the
 * painted trees, a river, a drop) unless a yard cell a piece can stand on
 * samples it. The yard refuses every cell over a collider
 * (`blockedYardCells`), so nothing stands there to lean, and flattening the
 * bank would sink the trees the camp paints on it. A texel no walker
 * reaches from the arrival point keeps its byte on the same terms: the
 * Spring's pool, its shore and the woods beside it lie behind a wall nobody
 * crosses, with no collider of their own, and blending them towards the yard
 * would drop the shore under the water's level and sink the bank's trees
 * (#6142, the Spring's 17×17).
 *
 * `<camp>` is a camp id (`CampId`): the yard square is that camp's limit.
 *
 * The PNG writer is `node:zlib` (deflate and CRC-32): there is no PNG
 * dependency in this workspace, and a heightmap is four chunks.
 *
 * Run (from apps/pmd-online):
 *   pnpm run author:camp-heightmap forest            # refuses an existing PNG
 *   pnpm run author:camp-heightmap forest --force    # overwrites it
 *   pnpm run author:camp-heightmap forest --out /tmp/forest.png
 *   pnpm run author:camp-heightmap forest --reflatten-yard   # in place
 *   pnpm run author:camp-heightmap forest --reflatten-yard --out /tmp/forest.png
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { campYardSquare, type GrayImage } from '../src/app/features/home/view-3d/camp/camp-heightfield.ts';
import { decodeGrayPng } from '../src/testing/gray-png.ts';
import { hitsColliders } from '../src/app/features/home/scenes/base-ground.ts';
import { CELL_PX } from '../src/app/shared/lib/home-draw/furniture-draw.ts';
import { readDistrictMap, type ColliderSpec, type MapPoint, type MapRect, type TiledMapJson } from '../src/app/core/scenes/district-kit/district-map.ts';
import { CAMP_3D } from '../src/app/features/home/config/camp-3d.config.ts';
import { YARD_LIMIT_BY_CAMP } from '../src/app/shared/config/home/yard-plots.config.ts';
import type { CampId } from '../src/app/shared/config/camp-id.ts';

type AuthorConfig = Pick<typeof CAMP_3D, 'texelPx' | 'author'>;

/** Is this a camp a base stands on, so it has a yard limit (`YARD_LIMIT_BY_CAMP`)? */
export function isYardCamp(value: string): value is CampId {
    return Object.hasOwn(YARD_LIMIT_BY_CAMP, value);
}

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

/**
 * Is a texel centre flat with the yard? A texel whose centre is within one
 * texel of the square interpolates into it, so it is flat too: every px
 * INSIDE the square then samples flat texels only.
 */
function flatOver(yard: MapRect, texelPx: number, point: MapPoint): boolean {
    const flatRect = { x: yard.x - texelPx, y: yard.y - texelPx, w: yard.w + 2 * texelPx, h: yard.h + 2 * texelPx };
    return distanceToRect(point, flatRect) === 0;
}

/**
 * A texel's value with the yard blended in: the door's value over the flat
 * square, fading back to `value` over `yardBlendPx` past its edge, and
 * `value` itself beyond. Unrounded.
 */
function blendIntoYard(value: number, doorValue: number, yard: MapRect, point: MapPoint, config: AuthorConfig): number {
    if (flatOver(yard, config.texelPx, point)) return doorValue;
    const weight = Math.max(0, 1 - distanceToRect(point, yard) / config.author.yardBlendPx);
    return value + (doorValue - value) * weight;
}

/**
 * The texels a walker reaches: a 4-way flood over texel centres from the
 * arrival point's texel, never into a centre inside a collider. Colliders
 * sit on the 8 px grid a texel is, so a wall stays a wall at this grain.
 * `null` (every texel reached) for a map with no arrival point.
 */
function reachedTexels(start: MapPoint | undefined, colliders: readonly ColliderSpec[], cols: number, rows: number, texelPx: number): Uint8Array | null {
    if (!start) return null;
    const centre = (index: number): MapPoint => ({ x: (index % cols) * texelPx + texelPx / 2, y: Math.floor(index / cols) * texelPx + texelPx / 2 });
    const reached = new Uint8Array(cols * rows);
    const first = Math.min(rows - 1, Math.floor(start.y / texelPx)) * cols + Math.min(cols - 1, Math.floor(start.x / texelPx));
    const queue = [first];
    reached[first] = 1;
    for (let head = 0; head < queue.length; head++) {
        const index = queue[head];
        const i = index % cols;
        const visit = (other: number) => {
            if (reached[other] || insideCollider(centre(other), colliders)) return;
            reached[other] = 1;
            queue.push(other);
        };
        if (i > 0) visit(index - 1);
        if (i < cols - 1) visit(index + 1);
        if (index >= cols) visit(index - cols);
        if (index < (rows - 1) * cols) visit(index + cols);
    }
    return reached;
}

/**
 * The texels a re-flatten keeps (#6142): each whose centre lies inside one
 * of the map's colliders or that no walker reaches (`reached`, the ground
 * behind the Spring's wall), unless a cell of the yard square that the yard
 * does NOT refuse (`hitsColliders`, as `blockedYardCells` asks it) reads
 * it. A cell's ground is bilinear between texel centres, so a texel
 * centred less than `texelPx` from a cell, on both axes, is part of that
 * cell's ground: flattening it keeps a free cell level to its edges where
 * the cell grid sits half a texel off the texel grid (the Cliff's rows).
 */
function keptTexels(
    yard: MapRect,
    colliders: readonly ColliderSpec[],
    reached: Uint8Array | null,
    cols: number,
    rows: number,
    texelPx: number,
): Uint8Array {
    const cellCols = Math.round(yard.w / CELL_PX);
    const cellRows = Math.round(yard.h / CELL_PX);
    const cell = (col: number, row: number): MapRect => ({ x: yard.x + col * CELL_PX, y: yard.y + row * CELL_PX, w: CELL_PX, h: CELL_PX });
    const free = new Uint8Array(cellCols * cellRows);
    for (let row = 0; row < cellRows; row++) {
        for (let col = 0; col < cellCols; col++) free[row * cellCols + col] = hitsColliders(cell(col, row), colliders) ? 0 : 1;
    }
    const kept = new Uint8Array(cols * rows);
    for (let index = 0; index < kept.length; index++) {
        const point = { x: (index % cols) * texelPx + texelPx / 2, y: Math.floor(index / cols) * texelPx + texelPx / 2 };
        const behindWall = !!reached && !reached[index];
        if (!behindWall && !insideCollider(point, colliders)) continue;
        // The cells whose px lie within one texel of this centre, on both axes.
        const col0 = Math.max(0, Math.floor((point.x - texelPx - yard.x) / CELL_PX));
        const col1 = Math.min(cellCols - 1, Math.ceil((point.x + texelPx - yard.x) / CELL_PX) - 1);
        const row0 = Math.max(0, Math.floor((point.y - texelPx - yard.y) / CELL_PX));
        const row1 = Math.min(cellRows - 1, Math.ceil((point.y + texelPx - yard.y) / CELL_PX) - 1);
        let read = false;
        for (let row = row0; row <= row1 && !read; row++) {
            for (let col = col0; col <= col1 && !read; col++) {
                if (!free[row * cellCols + col]) continue;
                const { x, y } = cell(col, row);
                read = x < point.x + texelPx && x + CELL_PX > point.x - texelPx && y < point.y + texelPx && y + CELL_PX > point.y - texelPx;
            }
        }
        if (!read) kept[index] = 1;
    }
    return kept;
}

/** What `reflattenCampYard` did, for the summary and the spec. */
export interface ReflattenedHeightmap {
    readonly image: GrayImage;
    /** The value the square is flat at: the door texel's, as the PNG had it. */
    readonly doorValue: number;
    readonly yard: MapRect;
    /** How many texels changed value. */
    readonly changedTexels: number;
    /** How many texels in reach of the yard kept their byte for a collider over them, or for lying where no walker reaches. */
    readonly keptTexels: number;
}

/**
 * Re-flatten the yard square into an existing heightmap, and nothing else
 * (#4606). The square is `campYardSquare` round the map's `house` point, at
 * the camp's own yard limit; it is flat at the value of the texel under the
 * door, which every earlier pass left flat, so the yard keeps the height it
 * already had. Texels within `yardBlendPx` of the square blend towards it
 * from their OWN value (a hand edit there is softened, never replaced by
 * the first pass's clearing), and every texel past that keeps its byte. So
 * does every texel whose centre lies inside one of the map's colliders, or
 * that no walker reaches from the `spawn` point (#6142), and that no free
 * yard cell reads (`keptTexels`): the edge bank, the camp's own water and
 * drops, and the ground behind a wall (the Spring's pool and the woods
 * beside it) stay where they were, and the yard refuses those cells
 * anyway. Run it once when a camp's
 * yard limit grows: a repeat run keeps the square and everything past the
 * blend, and softens the blend ring a little further towards the yard.
 * Throws on a map with no `house` point or an image whose size is not the
 * map's.
 */
export function reflattenCampYard(image: GrayImage, map: TiledMapJson, camp: CampId, config: AuthorConfig = CAMP_3D): ReflattenedHeightmap {
    const data = readDistrictMap(map);
    const { texelPx } = config;
    const cols = Math.ceil(data.widthPx / texelPx);
    const rows = Math.ceil(data.heightPx / texelPx);
    if (image.w !== cols || image.h !== rows) {
        throw new Error(`the heightmap is ${image.w}×${image.h} texels, but the map needs ${cols}×${rows}`);
    }
    if (image.data.length !== cols * rows) throw new Error(`heightmap ${cols}×${rows} needs ${cols * rows} bytes, got ${image.data.length}`);
    const house = data.anchors.get('house');
    if (!house) throw new Error('the map has no house point, so it has no yard to flatten');
    const yard = campYardSquare(house, camp);
    const doorTexel = Math.min(rows - 1, Math.floor(house.y / texelPx)) * cols + Math.min(cols - 1, Math.floor(house.x / texelPx));
    const doorValue = image.data[doorTexel];
    const reached = reachedTexels(data.anchors.get('spawn'), data.rawColliders, cols, rows, texelPx);
    const kept = keptTexels(yard, data.rawColliders, reached, cols, rows, texelPx);
    const out = new Uint8Array(image.data);
    let changedTexels = 0;
    let keptCount = 0;
    for (let index = 0; index < out.length; index++) {
        const point = { x: (index % cols) * texelPx + texelPx / 2, y: Math.floor(index / cols) * texelPx + texelPx / 2 };
        const before = out[index];
        const after = Math.round(Math.min(255, Math.max(0, blendIntoYard(before, doorValue, yard, point, config))));
        if (after === before) continue;
        if (kept[index]) {
            keptCount++;
            continue;
        }
        out[index] = after;
        changedTexels++;
    }
    return { image: { w: cols, h: rows, data: out }, doorValue, yard, changedTexels, keptTexels: keptCount };
}

/** The first pass over a camp map, its yard square the camp's limit. Pure: the same map and config give the same bytes. */
export function authorCampHeightmap(map: TiledMapJson, camp: CampId, config: AuthorConfig = CAMP_3D): AuthoredHeightmap {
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
    const yard = house ? campYardSquare(house, camp) : null;
    const doorValue = house ? ground(house) : null;
    const isFlat = (point: MapPoint): boolean => !!yard && flatOver(yard, texelPx, point);

    // The level ground, before the bank: the clearing blended into the flat yard.
    const level = (point: MapPoint): number => {
        const value = ground(point);
        if (!yard || doorValue === null) return value;
        return blendIntoYard(value, doorValue, yard, point, config);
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
    const reflatten = args.includes('--reflatten-yard');
    const outIndex = args.indexOf('--out');
    const out = outIndex >= 0 ? args[outIndex + 1] : undefined;
    const positional = args.filter((arg, i) => !arg.startsWith('--') && (outIndex < 0 || i !== outIndex + 1));
    const camp = positional[0];
    const unknown = args.filter(arg => arg.startsWith('--') && !['--force', '--out', '--reflatten-yard'].includes(arg));
    if (!camp || positional.length > 1 || (outIndex >= 0 && !out) || unknown.length > 0 || (reflatten && force)) {
        log('usage: author:camp-heightmap <camp> [--force] [--out <png>]');
        log('       author:camp-heightmap <camp> --reflatten-yard [--out <png>]');
        return 2;
    }
    if (!isYardCamp(camp)) {
        log(`${camp} is not a camp a base stands on (${Object.keys(YARD_LIMIT_BY_CAMP).join(', ')})`);
        return 2;
    }
    const mapPath = resolve(root, 'public/maps', `${camp}.json`);
    if (!existsSync(mapPath)) {
        log(`no map at ${mapPath}`);
        return 2;
    }
    const committed = resolve(root, 'public/maps/heightmaps', `${camp}.png`);
    const target = out ? resolve(root, out) : committed;
    const map = JSON.parse(readFileSync(mapPath, 'utf-8')) as TiledMapJson;
    if (reflatten) return runReflatten(map, camp, committed, target, log);
    if (existsSync(target) && !force) {
        log(`${target} exists; it is hand-editable, so pass --force to overwrite it, or --reflatten-yard to flatten only its yard`);
        return 1;
    }
    const authored = authorCampHeightmap(map, camp);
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

/** `--reflatten-yard`: the committed PNG in, its yard flattened, out to `target` (the same file unless `--out`). */
function runReflatten(map: TiledMapJson, camp: CampId, source: string, target: string, log: (line: string) => void): number {
    if (!existsSync(source)) {
        log(`no heightmap at ${source} to re-flatten; author it first (without --reflatten-yard)`);
        return 1;
    }
    let done: ReflattenedHeightmap;
    try {
        done = reflattenCampYard(decodeGrayPng(new Uint8Array(readFileSync(source))), map, camp);
    } catch (error) {
        log(`${source}: ${error instanceof Error ? error.message : String(error)}`);
        return 1;
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, encodeGrayPng(done.image));
    const { yard } = done;
    log(`${target}: yard ${yard.w}×${yard.h} px at (${yard.x},${yard.y}) flat at ${done.doorValue}; ${done.changedTexels} texels changed, ${done.keptTexels} under colliders or behind walls kept, the rest kept`);
    return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    process.exitCode = run(process.argv.slice(2));
}
